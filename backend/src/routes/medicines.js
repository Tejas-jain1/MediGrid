import express from 'express';
import {
  listMedicines,
  getMedicineDetail,
  createMedicineHandler,
  updateMedicineHandler,
  deleteMedicineHandler,
} from '../controllers/medicineController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { createMedicineSchema, updateMedicineSchema } from '../validators/schemas.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', listMedicines);
router.get('/:id', getMedicineDetail);
router.post('/', requireRole('super_admin', 'phc_admin'), validateBody(createMedicineSchema), createMedicineHandler);
router.patch('/:id', requireRole('super_admin', 'phc_admin'), validateBody(updateMedicineSchema), updateMedicineHandler);
router.delete('/:id', requireRole('super_admin'), deleteMedicineHandler);

export default router;
