import { EventEmitter } from 'events';

// Shared event bus for real-time SSE notification push across connected browsers/devices
export const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(200);

export function emitNotificationEvent(notification) {
  notificationBus.emit('notification', notification);
}
