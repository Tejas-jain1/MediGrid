import express from 'express';
import { listConsumption, logConsumption } from '../controllers/forecastController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { createConsumptionSchema } from '../validators/schemas.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', listConsumption);
router.post('/', validateBody(createConsumptionSchema), logConsumption);

export default router;
