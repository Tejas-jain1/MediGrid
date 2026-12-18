import express from 'express';
import {
  listRedistributions,
  recommendRedistributions,
  approveRecommendation,
  rejectRecommendation,
  executeRecommendationById,
  executeTransferLegacy,
  dismissRecommendationLegacy,
  getRedistributionHistory,
} from '../controllers/redistributionController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  recommendRedistributionSchema,
  rejectReasonSchema,
  executeTransferBodySchema,
} from '../validators/schemas.js';

const router = express.Router();
router.use(requireAuth);

router.get('/history', getRedistributionHistory);
router.get('/', listRedistributions);
router.post('/recommend', validateBody(recommendRedistributionSchema), recommendRedistributions);
router.post('/execute', validateBody(executeTransferBodySchema), executeTransferLegacy);
router.post('/dismiss', dismissRecommendationLegacy);
router.post('/:id/approve', requireRole('super_admin', 'phc_admin'), approveRecommendation);
router.post('/:id/reject', requireRole('super_admin', 'phc_admin'), validateBody(rejectReasonSchema), rejectRecommendation);
router.post('/:id/execute', executeRecommendationById);

export default router;
