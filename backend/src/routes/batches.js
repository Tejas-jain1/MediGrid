import express from 'express';
import {
  listBatches,
  getBatchesExpiry,
  getBatchById,
  createBatchHandler,
  updateBatchHandler,
} from '../controllers/batchController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { createBatchSchema, updateBatchSchema } from '../validators/schemas.js';

const router = express.Router();
router.use(requireAuth);

// Specific route MUST be registered before /:id
router.get('/expiry', getBatchesExpiry);
router.get('/', listBatches);
router.get('/:id', getBatchById);
router.post('/', requireRole('super_admin', 'phc_admin'), validateBody(createBatchSchema), createBatchHandler);
router.patch('/:id', requireRole('super_admin', 'phc_admin'), validateBody(updateBatchSchema), updateBatchHandler);

export default router;
