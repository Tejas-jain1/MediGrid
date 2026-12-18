import express from 'express';
import { listForecasts, getPhcMedicineForecast } from '../controllers/forecastController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', listForecasts);
router.get('/:phcId/:medicineId', getPhcMedicineForecast);

export default router;
