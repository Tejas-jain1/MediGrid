import express from 'express';
import { getAllData } from '../db/repository.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);
router.use(requireRole('DISTRICT_ADMIN', 'PHC_ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const data = await getAllData();
    let logs = data.auditLogs || [];
    if (req.user.role === 'DISTRICT_ADMIN') {
      logs = logs.filter(
        (l) => !l.district || l.district.toLowerCase() === req.user.district.toLowerCase()
      );
    } else {
      logs = logs.filter((l) => l.phcId === req.user.phcId);
    }
    res.json({ auditLogs: logs });
  } catch (err) {
    next(err);
  }
});

export default router;
