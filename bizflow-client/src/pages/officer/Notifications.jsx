import { Bell, CheckCheck, Circle, FileSearch } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { formatAppDate } from '../../data/applicationsDemoData.js';

function Notifications() {
  const {
    notifications = [],
    unreadNotificationIds = [],
    markAllNotificationsRead = () => {},
    markNotificationRead = () => {},
  } = useOutletContext();
  const unreadCount = unreadNotificationIds.length;

  return (
    <section aria-labelledby="officer-notifications-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">OFFICER INBOX</span>
          <h2 id="officer-notifications-title">Notifications</h2>
          <p>Assignments, application updates, document activity and announcements.</p>
        </div>
        {unreadCount > 0 && <button className="officer-secondary-button" onClick={markAllNotificationsRead} type="button"><CheckCheck aria-hidden="true" size={16} /> Mark all read</button>}
      </header>

      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <Bell aria-hidden="true" size={17} />
        <p>Updates are generated from your assigned applications and platform announcements.</p>
      </div>
      <div className="officer-inbox-summary"><strong>{unreadCount}</strong><span>unread</span><span className="officer-inbox-divider" /><span>{notifications.length} recent notifications</span></div>

      {notifications.length === 0 ? (
        <div className="officer-empty-state officer-empty-panel">
          <Bell aria-hidden="true" size={26} />
          <strong>You’re all caught up</strong>
          <span>New assignments and important application updates will appear here.</span>
        </div>
      ) : (
        <ul className="officer-inbox-list">
          {notifications.map((notification) => {
            const isRead = notification.isRead;
            return (
              <li className={isRead ? 'officer-inbox-item' : 'officer-inbox-item officer-inbox-item--unread'} key={notification.id}>
                <span aria-hidden="true" className="officer-inbox-marker">{isRead ? <Circle size={12} /> : <span />}</span>
                <div className="officer-inbox-content">
                  <div className="officer-inbox-title-row"><strong>{notification.title}</strong><time dateTime={notification.at}>{formatAppDate(notification.at)}</time></div>
                  <p>{notification.detail || notification.message}</p>
                  <div className="officer-inbox-actions">
                    {notification.applicationId
                      ? <Link
                        onClick={() => markNotificationRead(notification.id, true)}
                        to={`/officer/applications/${encodeURIComponent(notification.applicationId)}/review`}
                      ><FileSearch aria-hidden="true" size={15} /> Open application</Link>
                      : <span className="officer-notification-label">Platform announcement</span>}
                    <button onClick={() => markNotificationRead(notification.id, !isRead)} type="button">{isRead ? 'Mark unread' : 'Mark read'}</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default Notifications;
