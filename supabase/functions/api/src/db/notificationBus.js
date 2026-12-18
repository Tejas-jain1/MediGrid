import { EventEmitter } from 'node:events';

// In-isolate event bus (Realtime Postgres Changes handles cross-device sync in Supabase)
export const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(200);

export function emitNotificationEvent(notification) {
  notificationBus.emit('notification', notification);
}
