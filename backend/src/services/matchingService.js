import {
  getAllData,
  upsertMatchRecord,
  updateRequirementRecord,
  createNotification,
} from '../db/repository.js';
import { calculateDaysRemaining } from './expiryService.js';

function normalizeToken(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function normalizeUnit(unit) {
  const u = normalizeToken(unit);
  if (u === 'tablet' || u === 'tablets' || u === 'tab' || u === 'tabs') return 'tablet';
  if (u === 'capsule' || u === 'capsules' || u === 'cap' || u === 'caps') return 'capsule';
  if (u === 'sachet' || u === 'sachets') return 'sachet';
  if (u === 'vial' || u === 'vials') return 'vial';
  if (u === 'bottle' || u === 'bottles') return 'bottle';
  if (u === 'strip' || u === 'strips') return 'strip';
  return u;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

/**
 * Exact identity + formulation check (never matches solely on name similarity).
 * Supports verified equivalentGroup mapping only when strength, dosageForm, and unit match.
 */
export function isExactCompatibleMedicine(reqMed, reqEntity, offerMed, offerEntity) {
  const strengthMatch = normalizeToken(reqEntity.strength) === normalizeToken(offerEntity.strength);
  const formMatch = normalizeToken(reqEntity.dosageForm) === normalizeToken(offerEntity.dosageForm);
  const unitMatch = normalizeUnit(reqEntity.unit) === normalizeUnit(offerEntity.unit);

  if (!strengthMatch || !formMatch || !unitMatch) {
    return { compatible: false, matchType: null };
  }

  if (reqEntity.medicineId === offerEntity.medicineId) {
    return { compatible: true, matchType: 'Exact Identity' };
  }

  if (
    reqMed?.equivalentGroup &&
    offerMed?.equivalentGroup &&
    reqMed.equivalentGroup === offerMed.equivalentGroup
  ) {
    return { compatible: true, matchType: 'Verified Equivalent' };
  }

  return { compatible: false, matchType: null };
}

function computeMatchScore({ priority, distanceKm, expiryDaysRemaining, eligibleQty, reqRemaining }) {
  let score = 70;
  if (eligibleQty >= reqRemaining) score += 15;
  else score += Math.round((eligibleQty / Math.max(1, reqRemaining)) * 10);

  if (priority === 'Critical') score += 8;
  else if (priority === 'High') score += 5;

  if (distanceKm <= 50) score += 5;
  else if (distanceKm <= 250) score += 2;

  // Prefer redistributing near-expiry (15-60d) batches to prevent wastage
  if (expiryDaysRemaining >= 10 && expiryDaysRemaining <= 60) score += 5;

  return Math.min(100, score);
}

async function notifyPhcUsers({
  recipientPhcId,
  senderPhcId,
  title,
  message,
  notificationType,
  relatedRequirementId = null,
  relatedOfferId = null,
  relatedMatchId = null,
}) {
  const data = await getAllData();
  const recipients = data.users.filter((u) => {
    const status = String(u.approvalStatus || u.verificationStatus || '').toLowerCase();
    const role = String(u.role || '').toLowerCase();
    return (
      status === 'approved' &&
      u.phcId === recipientPhcId &&
      (role === 'phc_admin' || role === 'phc_staff' || role === 'pharmacist')
    );
  });

  if (recipients.length === 0) {
    await createNotification({
      recipientUserId: null,
      recipientPhcId,
      senderPhcId,
      title,
      message,
      notificationType,
      relatedRequirementId,
      relatedOfferId,
      relatedMatchId,
    });
    return;
  }

  for (const user of recipients) {
    await createNotification({
      recipientUserId: user.id,
      recipientPhcId,
      senderPhcId,
      title,
      message,
      notificationType,
      relatedRequirementId,
      relatedOfferId,
      relatedMatchId,
    });
  }
}

export async function runMatchingForRequirement(requirementId) {
  const data = await getAllData();
  const req = data.requirements.find((r) => r.id === requirementId);
  if (!req || ['Draft', 'Cancelled', 'Fulfilled', 'Expired'].includes(req.status)) {
    return [];
  }

  const reqRemaining = Math.max(0, req.requiredQuantity - (req.fulfilledQuantity || 0));
  if (reqRemaining <= 0) return [];

  const phcMap = new Map(data.phcs.map((p) => [p.id, p]));
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));
  const batchMap = new Map(data.batches.map((b) => [b.id, b]));
  const buyerPhc = phcMap.get(req.phcId);
  const reqMed = medMap.get(req.medicineId);

  const activeOfferStatuses = new Set(['Available', 'Partially Reserved']);
  const createdOrUpdatedMatches = [];

  for (const offer of data.surplusOffers) {
    if (offer.phcId === req.phcId) continue;
    if (!activeOfferStatuses.has(offer.status)) continue;

    const offerAvailable = Math.max(0, offer.surplusQuantity - (offer.reservedQuantity || 0));
    if (offerAvailable <= 0) continue;

    // Validate batch is not expired and offer has not expired
    const batch = batchMap.get(offer.batchId);
    const batchDays = calculateDaysRemaining(offer.expiryDate);
    const validDays = calculateDaysRemaining(offer.offerValidUntil);
    if (batchDays <= 0 || validDays < 0) continue;
    if (batch && batch.quantity - (batch.reservedQuantity || 0) <= 0) continue;

    // Batch must not expire before requiredByDate (if requiredByDate is in the future)
    if (req.requiredByDate && offer.expiryDate < req.requiredByDate) continue;

    const offerMed = medMap.get(offer.medicineId);
    const compat = isExactCompatibleMedicine(reqMed, req, offerMed, offer);
    if (!compat.compatible) continue;

    const batchFree = batch ? batch.quantity - (batch.reservedQuantity || 0) : offerAvailable;
    const eligibleQuantity = Math.min(reqRemaining, offerAvailable, batchFree);
    if (eligibleQuantity <= 0) continue;

    const sellerPhc = phcMap.get(offer.phcId);
    const distanceKm = haversineKm(
      buyerPhc?.latitude,
      buyerPhc?.longitude,
      sellerPhc?.latitude,
      sellerPhc?.longitude
    );
    const matchScore = computeMatchScore({
      priority: req.priority,
      distanceKm,
      expiryDaysRemaining: batchDays,
      eligibleQty: eligibleQuantity,
      reqRemaining,
    });

    const { match, isNew } = await upsertMatchRecord({
      requirementId: req.id,
      offerId: offer.id,
      buyerPhcId: req.phcId,
      sellerPhcId: offer.phcId,
      medicineId: req.medicineId,
      eligibleQuantity,
      distanceKm,
      matchScore,
      matchType: compat.matchType,
    });

    createdOrUpdatedMatches.push(match);

    if (isNew) {
      // Notify Seller PHC (offer owner)
      await notifyPhcUsers({
        recipientPhcId: offer.phcId,
        senderPhcId: req.phcId,
        title: `New Medicine Requirement Match (${req.medicineName})`,
        message: `New Medicine Requirement: ${req.phcName} requires ${reqRemaining} ${req.unit} of ${req.medicineName} (${req.strength} ${req.dosageForm}). Your PHC has a matching surplus offer (${offer.id}).`,
        notificationType: 'MATCH_FOUND_FOR_OFFER',
        relatedRequirementId: req.id,
        relatedOfferId: offer.id,
        relatedMatchId: match.id,
      });

      // Notify Buyer PHC (requirement owner)
      await notifyPhcUsers({
        recipientPhcId: req.phcId,
        senderPhcId: offer.phcId,
        title: `Surplus Match Found (${offer.medicineName})`,
        message: `Match Detected: ${offer.phcName} has ${eligibleQuantity} eligible ${offer.unit} of ${offer.medicineName} (${offer.strength} ${offer.dosageForm}) matching your requirement (${req.id}).`,
        notificationType: 'MATCH_FOUND_FOR_REQUIREMENT',
        relatedRequirementId: req.id,
        relatedOfferId: offer.id,
        relatedMatchId: match.id,
      });
    }
  }

  if (createdOrUpdatedMatches.length > 0 && req.status === 'Open') {
    await updateRequirementRecord(req.id, { status: 'Matching Found' });
  }

  return createdOrUpdatedMatches;
}

export async function runMatchingForOffer(offerId) {
  const data = await getAllData();
  const offer = data.surplusOffers.find((o) => o.id === offerId);
  if (!offer || ['Draft', 'Cancelled', 'Completed', 'Expired'].includes(offer.status)) {
    return [];
  }

  const batchDays = calculateDaysRemaining(offer.expiryDate);
  const validDays = calculateDaysRemaining(offer.offerValidUntil);
  if (batchDays <= 0 || validDays < 0) return [];

  const offerAvailable = Math.max(0, offer.surplusQuantity - (offer.reservedQuantity || 0));
  if (offerAvailable <= 0) return [];

  const phcMap = new Map(data.phcs.map((p) => [p.id, p]));
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));
  const batchMap = new Map(data.batches.map((b) => [b.id, b]));
  const sellerPhc = phcMap.get(offer.phcId);
  const offerMed = medMap.get(offer.medicineId);
  const batch = batchMap.get(offer.batchId);
  const batchFree = batch ? batch.quantity - (batch.reservedQuantity || 0) : offerAvailable;

  const openReqStatuses = new Set(['Open', 'Matching Found', 'Request Sent', 'Partially Fulfilled']);
  const createdOrUpdatedMatches = [];

  for (const req of data.requirements) {
    if (req.phcId === offer.phcId) continue;
    if (!openReqStatuses.has(req.status)) continue;

    const reqRemaining = Math.max(0, req.requiredQuantity - (req.fulfilledQuantity || 0));
    if (reqRemaining <= 0) continue;

    if (req.requiredByDate && offer.expiryDate < req.requiredByDate) continue;

    const reqMed = medMap.get(req.medicineId);
    const compat = isExactCompatibleMedicine(reqMed, req, offerMed, offer);
    if (!compat.compatible) continue;

    const eligibleQuantity = Math.min(reqRemaining, offerAvailable, batchFree);
    if (eligibleQuantity <= 0) continue;

    const buyerPhc = phcMap.get(req.phcId);
    const distanceKm = haversineKm(
      buyerPhc?.latitude,
      buyerPhc?.longitude,
      sellerPhc?.latitude,
      sellerPhc?.longitude
    );
    const matchScore = computeMatchScore({
      priority: req.priority,
      distanceKm,
      expiryDaysRemaining: batchDays,
      eligibleQty: eligibleQuantity,
      reqRemaining,
    });

    const { match, isNew } = await upsertMatchRecord({
      requirementId: req.id,
      offerId: offer.id,
      buyerPhcId: req.phcId,
      sellerPhcId: offer.phcId,
      medicineId: req.medicineId,
      eligibleQuantity,
      distanceKm,
      matchScore,
      matchType: compat.matchType,
    });

    createdOrUpdatedMatches.push(match);

    if (req.status === 'Open') {
      await updateRequirementRecord(req.id, { status: 'Matching Found' });
    }

    if (isNew) {
      // Notify Buyer PHC (requirement owner)
      await notifyPhcUsers({
        recipientPhcId: req.phcId,
        senderPhcId: offer.phcId,
        title: `New Surplus Available (${offer.medicineName})`,
        message: `New Surplus Available: ${offer.phcName} has ${offerAvailable} ${offer.unit} of ${offer.medicineName} (${offer.strength} ${offer.dosageForm}) available. This may fulfil your requirement (${req.id}).`,
        notificationType: 'MATCH_FOUND_FOR_REQUIREMENT',
        relatedRequirementId: req.id,
        relatedOfferId: offer.id,
        relatedMatchId: match.id,
      });

      // Notify Seller PHC (offer owner)
      await notifyPhcUsers({
        recipientPhcId: offer.phcId,
        senderPhcId: req.phcId,
        title: `Matching Requirement Found (${req.medicineName})`,
        message: `${req.phcName} has an open requirement (${req.id}) for ${reqRemaining} ${req.unit} of ${req.medicineName} matching your surplus offer (${offer.id}).`,
        notificationType: 'MATCH_FOUND_FOR_OFFER',
        relatedRequirementId: req.id,
        relatedOfferId: offer.id,
        relatedMatchId: match.id,
      });
    }
  }

  return createdOrUpdatedMatches;
}
