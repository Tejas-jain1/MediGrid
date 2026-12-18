import express from 'express';
import {
  listPublicPhcs,
  listPhcs,
  getPhcDetail,
  getPhcInventory,
  createPhcHandler,
  updatePhcHandler,
  deletePhcHandler,
} from '../controllers/phcController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { createPhcSchema, updatePhcSchema } from '../validators/schemas.js';

const router = express.Router();

// Public PHC directory (ID, name, district, state only) for registration dropdown
router.get('/public', listPublicPhcs);

router.use(requireAuth);

router.get('/', listPhcs);
router.post('/', requireRole('super_admin'), validateBody(createPhcSchema), createPhcHandler);
router.get('/:id/inventory', getPhcInventory);
router.get('/:id', getPhcDetail);
router.patch('/:id', requireRole('super_admin', 'phc_admin'), validateBody(updatePhcSchema), updatePhcHandler);
router.delete('/:id', requireRole('super_admin'), deletePhcHandler);

export default router;
