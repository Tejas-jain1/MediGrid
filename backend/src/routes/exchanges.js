import express from 'express';
import { getAllData } from '../db/repository.js';
import {
  sendExchangeRequest,
  acceptExchangeRequest,
  rejectExchangeRequest,
  cancelExchangeRequest,
  requestDistrictApproval,
  approveExchange,
  confirmDispatch,
  confirmReceipt,
} from '../services/exchangeService.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    const phcMap = new Map(data.phcs.map((p) => [p.id, p]));
    const medMap = new Map(data.medicines.map((m) => [m.id, m]));
    const reqMap = new Map(data.requirements.map((r) => [r.id, r]));
    const offerMap = new Map(data.surplusOffers.map((o) => [o.id, o]));
    const batchMap = new Map(data.batches.map((b) => [b.id, b]));

    const isDistrictScoped = (phcAId, phcBId) => {
      if (req.user.role === 'DISTRICT_ADMIN') {
        const dA = phcMap.get(phcAId)?.district?.toLowerCase();
        const dB = phcMap.get(phcBId)?.district?.toLowerCase();
        const myD = req.user.district.toLowerCase();
        return dA === myD || dB === myD;
      }
      return phcAId === req.user.phcId || phcBId === req.user.phcId;
    };

    const matches = data.matches
      .filter((m) => isDistrictScoped(m.buyerPhcId, m.sellerPhcId))
      .map((m) => {
        const rq = reqMap.get(m.requirementId);
        const ofr = offerMap.get(m.offerId);
        const med = medMap.get(m.medicineId);
        return {
          ...m,
          buyerPhcName: phcMap.get(m.buyerPhcId)?.name || m.buyerPhcId,
          sellerPhcName: phcMap.get(m.sellerPhcId)?.name || m.sellerPhcId,
          medicineName: med?.name || rq?.medicineName || m.medicineId,
          strength: med?.strength || rq?.strength || '',
          dosageForm: med?.dosageForm || rq?.dosageForm || '',
          unit: med?.unit || rq?.unit || 'units',
          batchNumber: ofr?.batchNumber || '',
          expiryDate: ofr?.expiryDate || '',
          requirementStatus: rq?.status || '',
          offerStatus: ofr?.status || '',
        };
      });

    const exchanges = data.exchanges
      .filter((e) => isDistrictScoped(e.buyerPhcId, e.sellerPhcId))
      .map((e) => {
        const rq = reqMap.get(e.requirementId);
        const ofr = offerMap.get(e.offerId);
        const med = medMap.get(e.medicineId);
        const batch = batchMap.get(e.batchId);
        return {
          ...e,
          buyerPhcName: phcMap.get(e.buyerPhcId)?.name || e.buyerPhcId,
          sellerPhcName: phcMap.get(e.sellerPhcId)?.name || e.sellerPhcId,
          medicineName: med?.name || rq?.medicineName || e.medicineId,
          strength: med?.strength || rq?.strength || '',
          dosageForm: med?.dosageForm || rq?.dosageForm || '',
          unit: med?.unit || rq?.unit || 'units',
          expiryDate: batch?.expiryDate || ofr?.expiryDate || '',
          direction:
            e.buyerPhcId === req.user.phcId
              ? 'OUTGOING'
              : e.sellerPhcId === req.user.phcId
                ? 'INCOMING'
                : 'DISTRICT',
        };
      });

    const transferLogs = (data.transferLogs || [])
      .filter((t) => isDistrictScoped(t.fromPhcId, t.toPhcId))
      .map((t) => ({
        ...t,
        fromPhcName: phcMap.get(t.fromPhcId)?.name || t.fromPhcId,
        toPhcName: phcMap.get(t.toPhcId)?.name || t.toPhcId,
        medicineName: medMap.get(t.medicineId)?.name || t.medicineId,
        unit: medMap.get(t.medicineId)?.unit || 'units',
      }));

    res.json({ matches, exchanges, transferLogs });
  } catch (err) {
    next(err);
  }
});

router.post('/matches/:matchId/request', async (req, res) => {
  try {
    const exchange = await sendExchangeRequest({
      matchId: req.params.matchId,
      requestedQuantity: req.body.requestedQuantity,
      user: req.user,
    });
    res.status(201).json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/accept', async (req, res) => {
  try {
    const exchange = await acceptExchangeRequest({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/reject', async (req, res) => {
  try {
    const exchange = await rejectExchangeRequest({
      exchangeId: req.params.id,
      reason: req.body.reason,
      user: req.user,
    });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/cancel', async (req, res) => {
  try {
    const exchange = await cancelExchangeRequest({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/request-approval', async (req, res) => {
  try {
    const exchange = await requestDistrictApproval({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/approve', requireRole('DISTRICT_ADMIN'), async (req, res) => {
  try {
    const exchange = await approveExchange({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/dispatch', async (req, res) => {
  try {
    const exchange = await confirmDispatch({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/receive', async (req, res) => {
  try {
    const exchange = await confirmReceipt({ exchangeId: req.params.id, user: req.user });
    res.json({ exchange });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
