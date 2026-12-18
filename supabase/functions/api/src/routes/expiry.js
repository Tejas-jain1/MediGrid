import express from 'express';
import {
  getExpiryReportHandler,
  getExpirySummaryHandler,
  getBatchExpiryDetail,
} from '../controllers/expiryController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/summary', getExpirySummaryHandler);
router.get('/', getExpiryReportHandler);
router.get('/:batchId', getBatchExpiryDetail);

export default router;
