import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';
import { hasFrontendSupabase, supabaseFrontend } from '../lib/supabase';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const seenIdsRef = useRef(new Set());

  const pushToast = useCallback((notif) => {
    if (!notif?.id || seenIdsRef.current.has(`toast-${notif.id}`)) return;
    seenIdsRef.current.add(`toast-${notif.id}`);
    setToasts((prev) => [notif, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== notif.id));
    }, 6500);
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const res = await api.getNotifications();
      const incoming = res.notifications || [];
      setNotifications(incoming);
      setUnreadCount(res.unreadCount || 0);

      if (seenIdsRef.current.size > 0) {
        for (const n of incoming) {
          if (!n.isRead && !seenIdsRef.current.has(n.id)) {
            pushToast(n);
          }
          seenIdsRef.current.add(n.id);
        }
      } else {
        incoming.forEach((n) => seenIdsRef.current.add(n.id));
      }
    } catch {
      // ignore transient polling failures
    }
  }, [user, pushToast]);

  useEffect(() => {
    seenIdsRef.current.clear();
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    fetchNotifications();

    let sbChannel = null;
    if (hasFrontendSupabase && supabaseFrontend) {
      sbChannel = supabaseFrontend
        .channel(`notifications-${user.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications' },
          () => {
            fetchNotifications();
          }
        )
        .subscribe();
    }

    const interval = setInterval(fetchNotifications, 15000);

    return () => {
      if (sbChannel && supabaseFrontend) {
        supabaseFrontend.removeChannel(sbChannel);
      }
      clearInterval(interval);
    };
  }, [user, fetchNotifications, pushToast]);

  const markRead = useCallback(async (id) => {
    const res = await api.markNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    return res.notification;
  }, []);

  const markAllRead = useCallback(async () => {
    await api.markAllNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        toasts,
        dismissToast,
        fetchNotifications,
        markRead,
        markAllRead,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}
