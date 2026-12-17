import express from 'express';
import { getAllData } from '../db/repository.js';
import { requireAuth, requireRole, normalizeRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);
router.use(requireRole('super_admin', 'phc_admin'));

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    let logs = data.auditLogs || [];
    if (normalizeRole(req.user.role) !== 'super_admin') {
      logs = logs.filter((l) => l.phcId === req.user.phcId);
    }
    res.json({
      auditLogs: logs,
      adminAuditLogs:
        normalizeRole(req.user.role) === 'super_admin' ? data.adminAuditLogs || [] : [],
    });
  } catch (err) {
    next(err);
  }
});

export default router;
