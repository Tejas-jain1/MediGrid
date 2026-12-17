import express from 'express';
import {
  getAllData,
  markNotificationRead,
  markAllNotificationsRead,
} from '../db/repository.js';
import { notificationBus } from '../db/notificationBus.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

function isNotificationForUser(notif, user) {
  if (notif.recipientUserId && notif.recipientUserId === user.id) return true;
  if (!notif.recipientUserId && notif.recipientPhcId && notif.recipientPhcId === user.phcId) {
    return true;
  }
  return false;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const data = await getAllData();
    const notifications = data.notifications
      .filter((n) => isNotificationForUser(n, req.user))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const unreadCount = notifications.filter((n) => !n.isRead).length;
    res.json({ notifications, unreadCount });
  } catch (err) {
    next(err);
  }
});

// Real-Time Server-Sent Events stream for cross-device instant push
router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ userId: req.user.id })}\n\n`);

  const onNotif = (notif) => {
    if (isNotificationForUser(notif, req.user)) {
      res.write(`event: notification\ndata: ${JSON.stringify(notif)}\n\n`);
    }
  };

  notificationBus.on('notification', onNotif);
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    notificationBus.off('notification', onNotif);
    res.end();
  });
});

router.patch('/:id/read', requireAuth, async (req, res) => {
  try {
    const updated = await markNotificationRead(req.params.id, req.user);
    res.json({ notification: updated });
  } catch (err) {
    res.status(err.message === 'Forbidden' ? 403 : 404).json({ error: err.message });
  }
});

router.post('/read-all', requireAuth, async (req, res, next) => {
  try {
    await markAllNotificationsRead(req.user);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
