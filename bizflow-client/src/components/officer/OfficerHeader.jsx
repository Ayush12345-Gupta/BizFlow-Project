import { Bell, Menu, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { formatAppDate } from '../../data/applicationsDemoData.js';
import { getOfficerIdentity } from '../../services/officerReviewService.js';
import { useAuth } from '../../hooks/useAuth.js';

const SEARCHABLE_PATHS = new Set([
  '/officer/applications',
  '/officer/reviews',
  '/officer/documents',
  '/officer/activity',
]);

const pageTitles = {
  '/officer': 'Officer Overview',
  '/officer/applications': 'Assigned Applications',
  '/officer/reviews': 'Application Reviews',
  '/officer/tasks': 'Department Tasks',
  '/officer/documents': 'Document Verification',
  '/officer/notifications': 'Notifications',
  '/officer/activity': 'Activity History',
  '/officer/profile': 'My Profile',
  '/officer/settings': 'Settings',
};

function OfficerHeader({
  searchTerm,
  onSearchChange,
  isSidebarOpen = false,
  onMenuClick,
  notifications = [],
  unreadNotificationIds = [],
  onMarkAllNotificationsRead = () => {},
  onMarkNotificationRead = () => {},
}) {
  const location = useLocation();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const unreadCount = unreadNotificationIds.length;
  const displayName = officer.name;
  const showSearch = SEARCHABLE_PATHS.has(location.pathname);
  const pageTitle = pageTitles[location.pathname] || (
    location.pathname.includes('/review') ? 'Application Review' : 'Officer Workspace'
  );

  return (
    <header className="officer-header">
      <div className="officer-header-main">
        <div className="officer-heading">
          <button
            aria-expanded={isSidebarOpen}
            aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="officer-menu-toggle"
            onClick={onMenuClick}
            type="button"
          >
            <Menu aria-hidden="true" size={20} />
          </button>
          <div>
            <h1>{pageTitle}</h1>
            <p>Review and manage applications assigned to your department.</p>
          </div>
        </div>

        {showSearch && (
          <label className="officer-search">
            <Search aria-hidden="true" size={17} />
            <input
              aria-label="Search assigned applications"
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search applications..."
              type="search"
              value={searchTerm}
            />
          </label>
        )}

        <div className="officer-header-actions">
          <div className="officer-popover-wrap">
            <button
              aria-expanded={isNotificationsOpen}
              aria-label={`Officer notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              className="officer-icon-button"
              onClick={() => setNotificationsOpen((open) => !open)}
              type="button"
            >
              <Bell aria-hidden="true" size={19} />
              {unreadCount > 0 && <span className="officer-notification-dot">{unreadCount}</span>}
            </button>
            {isNotificationsOpen && (
              <section aria-label="Officer notifications" className="officer-popover" role="dialog">
                <div className="officer-popover-heading">
                  <div><h2>Application updates</h2><span>{unreadCount} unread</span></div>
                  {unreadCount > 0 && (
                    <button className="officer-popover-action" onClick={onMarkAllNotificationsRead} type="button">Mark all read</button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="officer-notification-empty">No application updates yet.</p>
                ) : (
                  <ul className="officer-notification-list">
                    {notifications.slice(0, 10).map((notification) => {
                      const isUnread = !notification.isRead;
                      const content = (
                        <>
                          <strong>{notification.title}</strong>
                          <span>{notification.detail || notification.message}</span>
                          <time dateTime={notification.at}>{formatAppDate(notification.at)}</time>
                        </>
                      );
                      return (
                        <li className={isUnread ? 'is-unread' : ''} key={notification.id}>
                          {notification.applicationId ? (
                            <Link
                              onClick={() => {
                                onMarkNotificationRead(notification.id, true);
                                setNotificationsOpen(false);
                              }}
                              to={`/officer/applications/${encodeURIComponent(notification.applicationId)}/review`}
                            >
                              {content}
                            </Link>
                          ) : (
                            <span
                              onClick={() => isUnread && onMarkNotificationRead(notification.id, true)}
                              onKeyDown={(event) => {
                                if (!isUnread) return;
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onMarkNotificationRead(notification.id, true);
                                }
                              }}
                              role={isUnread ? 'button' : undefined}
                              tabIndex={isUnread ? 0 : undefined}
                            >
                              {content}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="officer-notification-demo">Updates are generated from your assigned applications.</p>
              </section>
            )}
          </div>
          <div className="officer-profile" aria-label="Officer profile">
            {officer.avatarDataUrl
              ? <img alt="" className="officer-avatar officer-avatar--image" src={officer.avatarDataUrl} />
              : <span className="officer-avatar">{displayName.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>}
            <span className="officer-profile-copy"><strong>{displayName}</strong><small>{officer.designation || officer.department}</small></span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default OfficerHeader;
