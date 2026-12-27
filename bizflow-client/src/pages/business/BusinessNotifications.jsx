import { useMemo } from 'react';
import { Bell, CheckCheck, Circle, FileSearch, Info } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { formatAppDate } from '../../data/applicationsDemoData.js';

function BusinessNotifications() {
  const {
    searchTerm = '',
    notifications = [],
    unreadNotificationIds = [],
    markAllNotificationsRead = () => {},
    markNotificationRead = () => {},
  } = useOutletContext();
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const visibleNotifications = useMemo(
    () => notifications.filter((notification) => !normalizedSearch || [
      notification.title,
      notification.detail || notification.message,
    ].some((value) => String(value || '').toLowerCase().includes(normalizedSearch))),
    [normalizedSearch, notifications],
  );

  return (
    <section aria-labelledby="business-notifications-title" className="business-notifications-page">
      <header className="business-notifications-heading">
        <div>
          <span className="approval-discovery-eyebrow">WORKSPACE UPDATES</span>
          <h2 id="business-notifications-title">Notifications</h2>
          <p>Application status, document reviews, and announcements from BizFlow.</p>
        </div>
        {unreadNotificationIds.length > 0 && (
          <button className="business-secondary-button" onClick={markAllNotificationsRead} type="button">
            <CheckCheck aria-hidden="true" size={16} /> Mark all read
          </button>
        )}
      </header>

      <div className="business-notifications-banner" role="note">
        <Info aria-hidden="true" size={16} />
        <p>Notifications are generated when your applications are submitted, reviewed, or updated.</p>
      </div>

      <p aria-live="polite" className="business-notifications-count">
        {unreadNotificationIds.length} unread · {visibleNotifications.length} notifications
      </p>

      {visibleNotifications.length === 0 ? (
        <div className="business-notifications-empty">
          <Bell aria-hidden="true" size={25} />
          <h3>{notifications.length ? 'No matching notifications' : 'You’re all caught up'}</h3>
          <p>{notifications.length ? 'Try another search term.' : 'Application updates and announcements will appear here.'}</p>
        </div>
      ) : (
        <ul className="business-notifications-list">
          {visibleNotifications.map((notification) => {
            const isUnread = !notification.isRead;
            return (
              <li className={`business-notification${isUnread ? ' business-notification--unread' : ''}`} key={notification.id}>
                <span aria-hidden="true" className="business-notification-marker">
                  {isUnread ? <span /> : <Circle size={12} />}
                </span>
                <div className="business-notification-content">
                  <div className="business-notification-title">
                    <strong>{notification.title}</strong>
                  </div>
                  <p>{notification.detail || notification.message}</p>
                  {notification.at && <time dateTime={notification.at}>{formatAppDate(notification.at)}</time>}
                </div>
                <div className="business-notification-actions">
                  {notification.applicationId ? (
                    <Link
                      onClick={() => markNotificationRead(notification.id, true)}
                      to={`/business/applications/${encodeURIComponent(notification.applicationId)}`}
                    >
                      <FileSearch aria-hidden="true" size={14} /> View application
                    </Link>
                  ) : <span>Workspace announcement</span>}
                  <button onClick={() => markNotificationRead(notification.id, isUnread)} type="button">
                    {isUnread ? 'Mark read' : 'Mark unread'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default BusinessNotifications;
