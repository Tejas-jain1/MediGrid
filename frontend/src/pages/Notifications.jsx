import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Check } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';

export default function Notifications() {
  const { user } = useAuth();
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications();
  const [filter, setFilter] = useState('ALL');
  const navigate = useNavigate();

  const visible =
    filter === 'UNREAD' ? notifications.filter((n) => !n.isRead) : notifications;

  const openRelated = async (n) => {
    if (!n.isRead) await markRead(n.id).catch(() => {});
    if (n.notificationType?.startsWith('USER_')) {
      navigate(user?.role === 'super_admin' ? '/admin/users' : '/profile');
    } else if (n.relatedExchangeId || n.relatedMatchId) {
      navigate('/exchange');
    } else if (n.relatedRequirementId) {
      navigate('/post-requirement');
    } else if (n.relatedOfferId) {
      navigate('/post-surplus');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Notification History & Real-Time Alerts
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cross-device updates for medicine matches, exchange requests, approvals, and account verification
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
            <button
              onClick={() => setFilter('ALL')}
              className={`rounded-lg px-3 py-1 font-semibold ${
                filter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              onClick={() => setFilter('UNREAD')}
              className={`rounded-lg px-3 py-1 font-semibold ${
                filter === 'UNREAD'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
          {unreadCount > 0 && (
            <button
              onClick={markAllRead}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark All Read
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <Bell className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            No notifications to display
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Real-time alerts appear here when matches, exchange requests, or approvals occur.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-4 shadow-sm transition ${
                n.isRead
                  ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  : 'border-teal-200 bg-teal-50/50 dark:border-teal-800/70 dark:bg-teal-950/30'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-teal-600" />}
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</h3>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    {n.notificationType}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {n.message}
                </p>
                <p className="font-mono text-[10px] text-slate-400">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openRelated(n)}
                  className="rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-800 dark:text-teal-300"
                >
                  Open
                </button>
                {!n.isRead && (
                  <button
                    onClick={() => markRead(n.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <Check className="h-3.5 w-3.5" /> Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
