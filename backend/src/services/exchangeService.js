import crypto from 'crypto';
import {
  getAllData,
  createExchangeRecord,
  updateExchangeRecord,
  updateMatchRecord,
  updateRequirementRecord,
  updateSurplusOfferRecord,
  updateBatch,
  createBatch,
  createNotification,
  addAuditLog,
  getDemoStoreMutable,
  persistDemoChanges,
  getDataSourceStatus,
} from '../db/repository.js';
import { getSupabaseClient } from '../db/supabase.js';
import { calculateDaysRemaining } from './expiryService.js';

// In-process async mutex to serialize reservation & dispatch mutations safely
let mutexChain = Promise.resolve();
function withExchangeLock(fn) {
  const next = mutexChain.then(fn, fn);
  mutexChain = next.catch(() => {});
  return next;
}

async function notifyPhcAndDistrict({
  recipientPhcId,
  senderPhcId,
  title,
  message,
  notificationType,
  relatedRequirementId = null,
  relatedOfferId = null,
  relatedMatchId = null,
  relatedExchangeId = null,
}) {
  const data = await getAllData();
  const recipients = data.users.filter(
    (u) =>
      u.verificationStatus === 'APPROVED' &&
      u.phcId === recipientPhcId &&
      (u.role === 'PHC_ADMIN' || u.role === 'PHARMACIST')
  );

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
      relatedExchangeId,
    });
    return;
  }

  for (const u of recipients) {
    await createNotification({
      recipientUserId: u.id,
      recipientPhcId,
      senderPhcId,
      title,
      message,
      notificationType,
      relatedRequirementId,
      relatedOfferId,
      relatedMatchId,
      relatedExchangeId,
    });
  }
}

async function notifyDistrictAdmins({
  districts,
  senderPhcId,
  title,
  message,
  notificationType,
  relatedExchangeId,
}) {
  const data = await getAllData();
  const lowerDistricts = new Set(districts.map((d) => String(d || '').toLowerCase()));
  const admins = data.users.filter(
    (u) =>
      u.verificationStatus === 'APPROVED' &&
      u.role === 'DISTRICT_ADMIN' &&
      lowerDistricts.has(String(u.district || '').toLowerCase())
  );

  for (const admin of admins) {
    await createNotification({
      recipientUserId: admin.id,
      recipientPhcId: admin.phcId,
      senderPhcId,
      title,
      message,
      notificationType,
      relatedExchangeId,
    });
  }
}

export async function sendExchangeRequest({ matchId, requestedQuantity, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const match = data.matches.find((m) => m.id === matchId);
    if (!match) throw new Error('Match record not found');

    const buyerPhc = data.phcs.find((p) => p.id === match.buyerPhcId);
    const sellerPhc = data.phcs.find((p) => p.id === match.sellerPhcId);
    const isAuthorizedBuyer =
      user.phcId === match.buyerPhcId ||
      (user.role === 'DISTRICT_ADMIN' &&
        buyerPhc?.district.toLowerCase() === user.district.toLowerCase());
    if (!isAuthorizedBuyer) {
      throw new Error('Only the requesting (buyer) PHC or its District Admin can initiate an exchange request');
    }

    const req = data.requirements.find((r) => r.id === match.requirementId);
    const offer = data.surplusOffers.find((o) => o.id === match.offerId);
    if (!req || !offer) throw new Error('Associated requirement or offer not found');

    const batch = data.batches.find((b) => b.id === offer.batchId);
    if (!batch) throw new Error('Offer batch no longer exists');
    if (calculateDaysRemaining(batch.expiryDate) <= 0) {
      throw new Error('Cannot request expired medicine batch');
    }

    const qty = Number(requestedQuantity || match.eligibleQuantity);
    if (!qty || qty <= 0) throw new Error('Requested quantity must be positive');

    const offerAvailable = offer.surplusQuantity - (offer.reservedQuantity || 0);
    const batchAvailable = batch.quantity - (batch.reservedQuantity || 0);
    const reqRemaining = req.requiredQuantity - (req.fulfilledQuantity || 0);

    if (qty > offerAvailable || qty > batchAvailable) {
      throw new Error(`Requested quantity (${qty}) exceeds available unreserved stock (${Math.min(offerAvailable, batchAvailable)})`);
    }
    if (qty > reqRemaining) {
      throw new Error(`Requested quantity (${qty}) exceeds remaining requirement (${reqRemaining})`);
    }

    const existingActive = data.exchanges.find(
      (e) =>
        e.matchId === match.id &&
        !['REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED'].includes(e.status)
    );
    if (existingActive) {
      throw new Error(`An active exchange (${existingActive.id}) already exists for this match`);
    }

    const requiresDistrictApproval = qty >= 200 || req.priority === 'Critical';

    const exchange = await createExchangeRecord({
      matchId: match.id,
      requirementId: req.id,
      offerId: offer.id,
      buyerPhcId: req.phcId,
      sellerPhcId: offer.phcId,
      medicineId: req.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      requestedQuantity: qty,
      offeredQuantity: offerAvailable,
      reservedQuantity: 0,
      requiresDistrictApproval,
      status: 'REQUEST_SENT',
      requestedBy: user.id,
    });

    await updateMatchRecord(match.id, { status: 'REQUEST_SENT' });
    await updateRequirementRecord(req.id, { status: 'Request Sent' });

    await notifyPhcAndDistrict({
      recipientPhcId: offer.phcId,
      senderPhcId: req.phcId,
      title: `Exchange Request Received (${req.medicineName})`,
      message: `${buyerPhc?.name || req.phcName} requested ${qty} ${req.unit} of ${req.medicineName} from your surplus offer ${offer.id} (Batch ${batch.batchNumber}).`,
      notificationType: 'EXCHANGE_REQUEST_SENT',
      relatedRequirementId: req.id,
      relatedOfferId: offer.id,
      relatedMatchId: match.id,
      relatedExchangeId: exchange.id,
    });

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_REQUEST_SENT',
      entityType: 'EXCHANGE',
      entityId: exchange.id,
      details: {
        requirementId: req.id,
        offerId: offer.id,
        quantity: qty,
        sellerPhcId: sellerPhc?.id,
      },
    });

    return exchange;
  });
}

export async function acceptExchangeRequest({ exchangeId, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange connection not found');
    if (ex.status !== 'REQUEST_SENT') {
      throw new Error(`Cannot accept exchange in status ${ex.status}`);
    }

    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);
    const buyerPhc = data.phcs.find((p) => p.id === ex.buyerPhcId);
    const canAccept =
      user.phcId === ex.sellerPhcId ||
      (user.role === 'DISTRICT_ADMIN' &&
        sellerPhc?.district.toLowerCase() === user.district.toLowerCase());
    if (!canAccept) {
      throw new Error('Only the offering (seller) PHC can accept this exchange request');
    }

    const batch = data.batches.find((b) => b.id === ex.batchId);
    const offer = data.surplusOffers.find((o) => o.id === ex.offerId);
    const req = data.requirements.find((r) => r.id === ex.requirementId);
    if (!batch || !offer || !req) throw new Error('Batch, offer, or requirement missing');

    // Critical safety checks before reserving stock
    if (calculateDaysRemaining(batch.expiryDate) <= 0) {
      throw new Error('Cannot accept exchange: source batch has expired');
    }

    const batchUnreserved = batch.quantity - (batch.reservedQuantity || 0);
    const offerUnreserved = offer.surplusQuantity - (offer.reservedQuantity || 0);
    if (batchUnreserved < ex.requestedQuantity || offerUnreserved < ex.requestedQuantity) {
      throw new Error(
        `Insufficient unreserved stock to reserve ${ex.requestedQuantity} units (Batch free: ${batchUnreserved}, Offer free: ${offerUnreserved})`
      );
    }

    // Reserve stock atomically on batch & surplus offer
    const nextBatchReserved = (batch.reservedQuantity || 0) + ex.requestedQuantity;
    const nextOfferReserved = (offer.reservedQuantity || 0) + ex.requestedQuantity;

    await updateBatch(batch.id, { reservedQuantity: nextBatchReserved });
    const nextOfferStatus =
      nextOfferReserved >= offer.surplusQuantity ? 'Fully Reserved' : 'Partially Reserved';
    await updateSurplusOfferRecord(offer.id, {
      reservedQuantity: nextOfferReserved,
      status: nextOfferStatus,
    });

    const nextExchangeStatus = ex.requiresDistrictApproval ? 'APPROVAL_PENDING' : 'ACCEPTED';
    const updatedEx = await updateExchangeRecord(ex.id, {
      status: nextExchangeStatus,
      reservedQuantity: ex.requestedQuantity,
    });

    if (ex.matchId) {
      await updateMatchRecord(ex.matchId, { status: 'ACCEPTED' });
    }

    await notifyPhcAndDistrict({
      recipientPhcId: ex.buyerPhcId,
      senderPhcId: ex.sellerPhcId,
      title: `Exchange Request Accepted (${req.medicineName})`,
      message: `${sellerPhc?.name || ex.sellerPhcId} accepted your request for ${ex.requestedQuantity} ${req.unit} of ${req.medicineName} (Batch ${batch.batchNumber}). Status: ${nextExchangeStatus}.`,
      notificationType: 'EXCHANGE_ACCEPTED',
      relatedRequirementId: req.id,
      relatedOfferId: offer.id,
      relatedMatchId: ex.matchId,
      relatedExchangeId: ex.id,
    });

    if (nextExchangeStatus === 'APPROVAL_PENDING') {
      await notifyDistrictAdmins({
        districts: [buyerPhc?.district, sellerPhc?.district],
        senderPhcId: ex.sellerPhcId,
        title: `District Approval Required: Exchange ${ex.id}`,
        message: `Exchange of ${ex.requestedQuantity} ${req.unit} ${req.medicineName} between ${sellerPhc?.name} and ${buyerPhc?.name} requires District Admin approval.`,
        notificationType: 'EXCHANGE_APPROVAL_REQUIRED',
        relatedExchangeId: ex.id,
      });
    }

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_ACCEPTED_AND_RESERVED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
      details: { reservedQuantity: ex.requestedQuantity, status: nextExchangeStatus },
    });

    return updatedEx;
  });
}

async function releaseReservationIfHeld(ex, data) {
  if (!ex.reservedQuantity || ex.reservedQuantity <= 0) return;
  const batch = data.batches.find((b) => b.id === ex.batchId);
  const offer = data.surplusOffers.find((o) => o.id === ex.offerId);

  if (batch) {
    await updateBatch(batch.id, {
      reservedQuantity: Math.max(0, (batch.reservedQuantity || 0) - ex.reservedQuantity),
    });
  }
  if (offer) {
    const nextOfferReserved = Math.max(0, (offer.reservedQuantity || 0) - ex.reservedQuantity);
    await updateSurplusOfferRecord(offer.id, {
      reservedQuantity: nextOfferReserved,
      status:
        offer.status === 'Cancelled' || offer.status === 'Expired'
          ? offer.status
          : nextOfferReserved > 0
            ? 'Partially Reserved'
            : 'Available',
    });
  }
}

export async function rejectExchangeRequest({ exchangeId, reason, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange connection not found');
    if (['COMPLETED', 'DISPATCHED', 'RECEIVED', 'CANCELLED', 'REJECTED'].includes(ex.status)) {
      throw new Error(`Cannot reject exchange in status ${ex.status}`);
    }

    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);
    const buyerPhc = data.phcs.find((p) => p.id === ex.buyerPhcId);
    const canReject =
      user.phcId === ex.sellerPhcId ||
      (user.role === 'DISTRICT_ADMIN' &&
        (sellerPhc?.district.toLowerCase() === user.district.toLowerCase() ||
          buyerPhc?.district.toLowerCase() === user.district.toLowerCase()));
    if (!canReject) {
      throw new Error('Unauthorized to reject this exchange');
    }

    await releaseReservationIfHeld(ex, data);

    const updatedEx = await updateExchangeRecord(ex.id, {
      status: 'REJECTED',
      reservedQuantity: 0,
      rejectionReason: reason || 'Rejected by offering PHC',
    });

    if (ex.matchId) {
      await updateMatchRecord(ex.matchId, { status: 'REJECTED' });
    }

    const req = data.requirements.find((r) => r.id === ex.requirementId);
    if (req && req.status === 'Request Sent') {
      await updateRequirementRecord(req.id, { status: 'Matching Found' });
    }

    await notifyPhcAndDistrict({
      recipientPhcId: ex.buyerPhcId,
      senderPhcId: ex.sellerPhcId,
      title: `Exchange Request Rejected (${req?.medicineName || ex.medicineId})`,
      message: `${sellerPhc?.name || ex.sellerPhcId} rejected exchange ${ex.id} for ${ex.requestedQuantity} ${req?.unit || 'units'}. Reason: ${updatedEx.rejectionReason}`,
      notificationType: 'EXCHANGE_REJECTED',
      relatedRequirementId: ex.requirementId,
      relatedOfferId: ex.offerId,
      relatedMatchId: ex.matchId,
      relatedExchangeId: ex.id,
    });

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_REJECTED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
      details: { reason: updatedEx.rejectionReason },
    });

    return updatedEx;
  });
}

export async function cancelExchangeRequest({ exchangeId, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange connection not found');
    if (['DISPATCHED', 'RECEIVED', 'COMPLETED', 'CANCELLED', 'REJECTED'].includes(ex.status)) {
      throw new Error(`Cannot cancel exchange in status ${ex.status}`);
    }

    const canCancel =
      user.phcId === ex.buyerPhcId ||
      user.phcId === ex.sellerPhcId ||
      user.role === 'DISTRICT_ADMIN';
    if (!canCancel) throw new Error('Unauthorized to cancel this exchange');

    await releaseReservationIfHeld(ex, data);

    const updatedEx = await updateExchangeRecord(ex.id, {
      status: 'CANCELLED',
      reservedQuantity: 0,
    });

    if (ex.matchId) {
      await updateMatchRecord(ex.matchId, { status: 'CANCELLED' });
    }

    const otherPhcId = user.phcId === ex.buyerPhcId ? ex.sellerPhcId : ex.buyerPhcId;
    await notifyPhcAndDistrict({
      recipientPhcId: otherPhcId,
      senderPhcId: user.phcId,
      title: `Exchange Cancelled (${ex.id})`,
      message: `Exchange ${ex.id} was cancelled. Any reserved stock has been released back to inventory.`,
      notificationType: 'EXCHANGE_CANCELLED',
      relatedExchangeId: ex.id,
    });

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_CANCELLED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
    });

    return updatedEx;
  });
}

export async function requestDistrictApproval({ exchangeId, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange not found');
    if (ex.status !== 'ACCEPTED') {
      throw new Error('Exchange must be in ACCEPTED state to request District Admin approval');
    }

    if (user.phcId !== ex.buyerPhcId && user.phcId !== ex.sellerPhcId) {
      throw new Error('Only participating PHCs can request approval');
    }

    const buyerPhc = data.phcs.find((p) => p.id === ex.buyerPhcId);
    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);
    const updatedEx = await updateExchangeRecord(ex.id, {
      requiresDistrictApproval: true,
      status: 'APPROVAL_PENDING',
    });

    await notifyDistrictAdmins({
      districts: [buyerPhc?.district, sellerPhc?.district],
      senderPhcId: user.phcId,
      title: `Approval Requested: Exchange ${ex.id}`,
      message: `Exchange ${ex.id} (${ex.requestedQuantity} units) awaits District Admin approval.`,
      notificationType: 'EXCHANGE_APPROVAL_REQUIRED',
      relatedExchangeId: ex.id,
    });

    return updatedEx;
  });
}

export async function approveExchange({ exchangeId, user }) {
  return withExchangeLock(async () => {
    if (user.role !== 'DISTRICT_ADMIN') {
      throw new Error('Only an authorized District Admin can approve transfers');
    }

    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange not found');
    if (ex.status !== 'APPROVAL_PENDING' && ex.status !== 'ACCEPTED') {
      throw new Error(`Exchange is in status ${ex.status} and cannot be approved`);
    }

    const buyerPhc = data.phcs.find((p) => p.id === ex.buyerPhcId);
    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);
    const inAuthorizedDistrict =
      buyerPhc?.district.toLowerCase() === user.district.toLowerCase() ||
      sellerPhc?.district.toLowerCase() === user.district.toLowerCase();
    if (!inAuthorizedDistrict) {
      throw new Error(`District Admin for ${user.district} cannot approve transfers outside their district`);
    }

    const batch = data.batches.find((b) => b.id === ex.batchId);
    if (!batch || calculateDaysRemaining(batch.expiryDate) <= 0) {
      throw new Error('Cannot approve transfer: batch is expired or missing');
    }

    const updatedEx = await updateExchangeRecord(ex.id, {
      status: 'APPROVED',
      approvedBy: user.id,
    });

    const req = data.requirements.find((r) => r.id === ex.requirementId);
    for (const targetPhcId of [ex.buyerPhcId, ex.sellerPhcId]) {
      await notifyPhcAndDistrict({
        recipientPhcId: targetPhcId,
        senderPhcId: user.phcId,
        title: `Transfer Approved (${req?.medicineName || ex.medicineId})`,
        message: `District Admin approved exchange ${ex.id} for ${ex.requestedQuantity} ${req?.unit || 'units'} of ${req?.medicineName || ex.medicineId}. Ready for dispatch.`,
        notificationType: 'EXCHANGE_APPROVED',
        relatedRequirementId: ex.requirementId,
        relatedOfferId: ex.offerId,
        relatedExchangeId: ex.id,
      });
    }

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_APPROVED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
    });

    return updatedEx;
  });
}

export async function confirmDispatch({ exchangeId, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange not found');
    if (user.phcId !== ex.sellerPhcId) {
      throw new Error('Only the dispatching (seller) PHC can confirm dispatch');
    }
    if (ex.status === 'APPROVAL_PENDING') {
      throw new Error('District Admin approval is required before dispatch');
    }
    if (!['ACCEPTED', 'APPROVED'].includes(ex.status)) {
      throw new Error(`Cannot dispatch exchange in status ${ex.status}`);
    }

    const batch = data.batches.find((b) => b.id === ex.batchId);
    if (!batch) throw new Error('Source batch not found');
    if (calculateDaysRemaining(batch.expiryDate) <= 0) {
      throw new Error('Blocked dispatch: source batch has expired');
    }
    if (batch.quantity < ex.reservedQuantity) {
      throw new Error('Batch stock is insufficient for dispatch');
    }

    const updatedEx = await updateExchangeRecord(ex.id, {
      status: 'DISPATCHED',
      dispatchedAt: new Date().toISOString(),
    });

    await updateSurplusOfferRecord(ex.offerId, { status: 'Transfer Pending' });

    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);
    const req = data.requirements.find((r) => r.id === ex.requirementId);
    await notifyPhcAndDistrict({
      recipientPhcId: ex.buyerPhcId,
      senderPhcId: ex.sellerPhcId,
      title: `Medicine Dispatched (${req?.medicineName || ex.medicineId})`,
      message: `${sellerPhc?.name || ex.sellerPhcId} dispatched ${ex.reservedQuantity} ${req?.unit || 'units'} (Batch ${batch.batchNumber}). Please confirm receipt upon arrival.`,
      notificationType: 'EXCHANGE_DISPATCHED',
      relatedExchangeId: ex.id,
    });

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_DISPATCHED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
    });

    return updatedEx;
  });
}

export async function confirmReceipt({ exchangeId, user }) {
  return withExchangeLock(async () => {
    const data = await getAllData();
    const ex = data.exchanges.find((e) => e.id === exchangeId);
    if (!ex) throw new Error('Exchange not found');
    if (user.phcId !== ex.buyerPhcId) {
      throw new Error('Only the receiving (buyer) PHC can confirm receipt');
    }
    if (ex.status !== 'DISPATCHED') {
      throw new Error('Exchange must be DISPATCHED before confirming receipt');
    }

    const batch = data.batches.find((b) => b.id === ex.batchId);
    const offer = data.surplusOffers.find((o) => o.id === ex.offerId);
    const req = data.requirements.find((r) => r.id === ex.requirementId);
    if (!batch || !offer || !req) throw new Error('Batch, offer, or requirement missing');

    if (calculateDaysRemaining(batch.expiryDate) <= 0) {
      throw new Error('Blocked completion: batch expired in transit');
    }

    const transferQty = ex.reservedQuantity || ex.requestedQuantity;
    if (batch.quantity < transferQty) {
      throw new Error('Source batch lacks sufficient stock to complete transfer');
    }

    // 1. Deduct physical & reserved stock from seller batch
    await updateBatch(batch.id, {
      quantity: batch.quantity - transferQty,
      reservedQuantity: Math.max(0, (batch.reservedQuantity || 0) - transferQty),
    });

    // 2. Credit destination PHC batch
    const destBatchNumber = `${batch.batchNumber}-EX-${ex.buyerPhcId.replace('PHC-', '')}`;
    const existingDest = data.batches.find(
      (b) => b.phcId === ex.buyerPhcId && b.batchNumber === destBatchNumber
    );
    if (existingDest) {
      await updateBatch(existingDest.id, { quantity: existingDest.quantity + transferQty });
    } else {
      await createBatch({
        batchNumber: destBatchNumber,
        phcId: ex.buyerPhcId,
        medicineId: ex.medicineId,
        quantity: transferQty,
        manufacturingDate: batch.manufacturingDate,
        expiryDate: batch.expiryDate,
      });
    }

    // 3. Update surplus offer remaining & status
    const nextOfferTotal = Math.max(0, offer.surplusQuantity - transferQty);
    const nextOfferReserved = Math.max(0, (offer.reservedQuantity || 0) - transferQty);
    await updateSurplusOfferRecord(offer.id, {
      surplusQuantity: Math.max(1, nextOfferTotal), // DB check constraint > 0 when still active
      reservedQuantity: nextOfferReserved,
      status: nextOfferTotal <= 0 ? 'Completed' : nextOfferReserved > 0 ? 'Partially Reserved' : 'Available',
    });

    // 4. Update requirement fulfilled quantity & status
    const nextFulfilled = (req.fulfilledQuantity || 0) + transferQty;
    await updateRequirementRecord(req.id, {
      fulfilledQuantity: nextFulfilled,
      status: nextFulfilled >= req.requiredQuantity ? 'Fulfilled' : 'Partially Fulfilled',
    });

    // 5. Mark exchange RECEIVED -> COMPLETED and log transfer
    const nowIso = new Date().toISOString();
    const completedEx = await updateExchangeRecord(ex.id, {
      status: 'COMPLETED',
      reservedQuantity: 0,
      receivedAt: nowIso,
      completedAt: nowIso,
    });

    if (ex.matchId) {
      await updateMatchRecord(ex.matchId, { status: 'COMPLETED' });
    }

    const { dataSource } = getDataSourceStatus();
    if (dataSource === 'supabase' && getSupabaseClient()) {
      await getSupabaseClient().from('transfer_logs').insert({
        recommendation_key: `EXCHANGE-${ex.id}`,
        from_phc_id: ex.sellerPhcId,
        to_phc_id: ex.buyerPhcId,
        medicine_id: ex.medicineId,
        batch_number: batch.batchNumber,
        quantity: transferQty,
        status: 'Executed',
        reason: `Exchange ${ex.id} completed for requirement ${req.id}`,
        actor_user_id: user.id,
      });
    } else {
      const store = getDemoStoreMutable();
      store.transferLogs.unshift({
        id: `tr-${crypto.randomUUID().slice(0, 8)}`,
        recommendationKey: `EXCHANGE-${ex.id}`,
        fromPhcId: ex.sellerPhcId,
        toPhcId: ex.buyerPhcId,
        medicineId: ex.medicineId,
        batchNumber: batch.batchNumber,
        quantity: transferQty,
        status: 'Executed',
        reason: `Exchange ${ex.id} completed for requirement ${req.id}`,
        actorUserId: user.id,
        createdAt: nowIso,
      });
      persistDemoChanges();
    }

    const buyerPhc = data.phcs.find((p) => p.id === ex.buyerPhcId);
    const sellerPhc = data.phcs.find((p) => p.id === ex.sellerPhcId);

    for (const targetPhcId of [ex.buyerPhcId, ex.sellerPhcId]) {
      await notifyPhcAndDistrict({
        recipientPhcId: targetPhcId,
        senderPhcId: ex.buyerPhcId,
        title: `Transfer Completed (${req.medicineName})`,
        message: `Exchange ${ex.id} completed: ${transferQty} ${req.unit} of ${req.medicineName} transferred from ${sellerPhc?.name} to ${buyerPhc?.name}.`,
        notificationType: 'EXCHANGE_COMPLETED',
        relatedRequirementId: req.id,
        relatedOfferId: offer.id,
        relatedExchangeId: ex.id,
      });
    }

    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'EXCHANGE_COMPLETED',
      entityType: 'EXCHANGE',
      entityId: ex.id,
      details: { quantity: transferQty, batchNumber: batch.batchNumber },
    });

    return completedEx;
  });
}
