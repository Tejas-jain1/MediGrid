import {
  getAllData,
  markNotificationRead,
  markAllNotificationsRead,
} from '../db/repository.js';
import { notificationBus } from '../db/notificationBus.js';
import { normalizeRole } from '../middleware/auth.js';

function isNotificationForUser(notif, user) {
  if (normalizeRole(user.role) === 'super_admin' && !notif.recipientUserId) return true;
  if (notif.recipientUserId && notif.recipientUserId === user.id) return true;
  if (!notif.recipientUserId && notif.recipientPhcId && notif.recipientPhcId === user.phcId) {
    return true;
  }
  return false;
}

export async function listNotifications(req, res, next) {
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
}

export function streamNotifications(req, res) {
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
}

export async function markOneRead(req, res, next) {
  try {
    const updated = await markNotificationRead(req.params.id, req.user);
    res.json({ notification: updated });
  } catch (err) {
    const status = err.message === 'Forbidden' ? 403 : 404;
    res.status(status).json({ error: err.message });
  }
}

export async function markAllRead(req, res, next) {
  try {
    await markAllNotificationsRead(req.user);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}
