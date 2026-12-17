import express from 'express';
import {
  listNotifications,
  streamNotifications,
  markOneRead,
  markAllRead,
} from '../controllers/notificationController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, listNotifications);
router.get('/stream', requireAuth, streamNotifications);
router.patch('/read-all', requireAuth, markAllRead);
router.post('/read-all', requireAuth, markAllRead);
router.patch('/:id/read', requireAuth, markOneRead);

export default router;
