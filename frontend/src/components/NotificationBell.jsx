import { useEffect, useRef, useState } from 'react';
import { Bell, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { formatRelativeTime } from '../services/validation.js';
import { useToast } from '../context/ToastContext.jsx';

export default function NotificationBell() {
  const {
    notifications,
    unreadCount,
    notificationsLoading,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      fetchNotifications();
    }
  };

  const handleItemClick = async (item) => {
    if (item.isRead) return;
    try {
      await markNotificationRead(item.id);
    } catch {
      showToast('Could not mark notification as read.', 'error');
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
    } catch {
      showToast('Could not update notifications.', 'error');
    }
  };

  return (
    <div className="popover-anchor" ref={containerRef}>
      <button
        type="button"
        className="icon-btn"
        onClick={handleToggle}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="notif-count-badge" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="dropdown-panel notif-panel" role="region" aria-label="Notifications">
          <div className="notif-header">
            <span className="notif-title">
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </span>
            {unreadCount > 0 && (
              <button type="button" className="btn-link" onClick={handleMarkAll}>
                Mark all read
              </button>
            )}
          </div>

          <div className="notif-list">
            {notificationsLoading && notifications.length === 0 ? (
              <div className="loading-inline">
                <Loader2 size={16} className="spin" />
                <span>Loading...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="notif-empty">No notifications yet.</div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`notif-item ${item.isRead ? '' : 'unread'}`}
                  onClick={() => handleItemClick(item)}
                >
                  <span className="notif-message">{item.message}</span>
                  <span className="notif-time">
                    <span>{formatRelativeTime(item.createdAt)}</span>
                    {!item.isRead && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Unread</span>
                      </>
                    )}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
