import express from 'express';
import {
  getDashboard,
  getDashboardStats,
  getDashboardAlerts,
  getDashboardStockSummary,
  postResetDemo,
} from '../controllers/dashboardController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, getDashboard);
router.get('/stats', requireAuth, getDashboardStats);
router.get('/alerts', requireAuth, getDashboardAlerts);
router.get('/stock-summary', requireAuth, getDashboardStockSummary);
router.post('/reset-demo', requireAuth, requireRole('super_admin', 'phc_admin'), postResetDemo);

export default router;
