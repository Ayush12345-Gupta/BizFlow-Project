import { Bell, ChevronDown, LogOut, Menu, Search, Settings, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

const SEARCHABLE_PATHS = new Set([
  '/business',
  '/business/businesses',
  '/business/approvals',
  '/business/applications',
  '/business/notifications',
]);

const pageTitles = {
  '/business': 'Overview',
  '/business/businesses': 'My Businesses',
  '/business/checklist': 'Approval Checklist',
  '/business/applications/new': 'New Application',
  '/business/applications': 'My Applications',
  '/business/documents': 'Documents',
  '/business/compliance': 'Compliance & Renewals',
  '/business/notifications': 'Notifications',
  '/business/settings': 'Settings',
  '/business/approvals': 'Discover Approvals',
  '/business/profile': 'Business Profile',
};

function Header({
  searchTerm,
  onSearchChange,
  isSidebarOpen,
  onMenuClick,
  notifications = [],
  unreadNotificationIds,
  onMarkAllNotificationsRead,
}) {
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const [isProfileOpen, setProfileOpen] = useState(false);
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const displayName = user?.name || 'Business Owner';
  const unreadCount = unreadNotificationIds.length;
  const firstName = displayName.split(' ')[0];
  const isBusinessesPage = location.pathname === '/business/businesses';
  const isApprovalDiscoveryPage = ['/business/approvals', '/business/checklist'].includes(location.pathname);
  const showSearch = SEARCHABLE_PATHS.has(location.pathname);
  const pageTitle = pageTitles[location.pathname]
    || (location.pathname.startsWith('/business/applications/') ? 'Application Details' : 'Business Workspace');
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (!showSearch) return undefined;
    function handleKeyDown(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSearch]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true, state: null });
  }

  return (
    <header className="business-header">
      <div className="business-header-main">
        <div className="business-heading">
          <button
            aria-expanded={isSidebarOpen}
            aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="business-menu-toggle"
            onClick={onMenuClick}
            type="button"
          >
            <Menu aria-hidden="true" size={20} />
          </button>
          <div>
            <h1>{pageTitle}</h1>
            <p>Welcome back, {firstName}. Here’s your approvals overview.</p>
          </div>
        </div>

        {showSearch && (
          <label className="business-search">
            <Search aria-hidden="true" size={17} />
            <input
              ref={searchInputRef}
              aria-label={
                isBusinessesPage
                  ? 'Search businesses by name'
                  : isApprovalDiscoveryPage
                    ? 'Search approvals'
                    : 'Search applications'
              }
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={
                isBusinessesPage
                  ? 'Search business name...'
                  : isApprovalDiscoveryPage
                    ? 'Search approvals...'
                    : 'Search applications...'
              }
              type="search"
              value={searchTerm}
            />
            <kbd>⌘ K</kbd>
          </label>
        )}

        <div className="business-header-actions">
          <div className="header-popover-wrap">
            <button
              aria-expanded={isNotificationsOpen}
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              className={`business-icon-button${isNotificationsOpen ? ' business-icon-button--active' : ''}`}
              onClick={() => {
                setNotificationsOpen((open) => !open);
                setProfileOpen(false);
              }}
              type="button"
            >
              <Bell aria-hidden="true" size={19} />
              {unreadCount > 0 && <span aria-hidden="true" className="notification-dot">{unreadCount}</span>}
            </button>
            {isNotificationsOpen && (
              <section aria-label="Notifications" className="header-popover notification-popover" role="dialog">
                <div className="popover-heading">
                  <div><h2>Notifications</h2><span>{unreadCount} unread</span></div>
                  {unreadCount > 0 && (
                    <button className="popover-action" onClick={onMarkAllNotificationsRead} type="button">Mark all read</button>
                  )}
                </div>
                <ul className="notification-list">
                  {notifications.map((notification) => {
                    const isUnread = unreadNotificationIds.includes(notification.id);

                    return (
                      <li className={isUnread ? 'notification-item notification-item--unread' : 'notification-item'} key={notification.id}>
                        <span aria-hidden="true" className="notification-item-dot" />
                        <div><strong>{notification.title}</strong><small>{notification.detail}</small></div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          <div className="header-popover-wrap">
            <button
              aria-expanded={isProfileOpen}
              aria-label="Open profile menu"
              className="profile-menu-button"
              onClick={() => {
                setProfileOpen((open) => !open);
                setNotificationsOpen(false);
              }}
              type="button"
            >
              <span aria-hidden="true" className="profile-avatar">{displayName.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>
              <span className="profile-menu-copy"><strong>{displayName}</strong><small>Business Owner</small></span>
              <ChevronDown aria-hidden="true" className="profile-chevron" size={15} />
            </button>
            {isProfileOpen && (
              <div aria-label="Profile menu" className="header-popover profile-popover" role="menu">
                <div className="profile-popover-person">
                  <span aria-hidden="true" className="profile-avatar">{displayName.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>
                  <div><strong>{displayName}</strong><small>{user?.email || ''}</small></div>
                </div>
                <Link onClick={() => setProfileOpen(false)} role="menuitem" to="/business/profile">
                  <UserRound aria-hidden="true" size={16} /> Business profile
                </Link>
                <Link onClick={() => setProfileOpen(false)} role="menuitem" to="/business/settings">
                  <Settings aria-hidden="true" size={16} /> Settings
                </Link>
                <button onClick={handleLogout} role="menuitem" type="button">
                  <LogOut aria-hidden="true" size={16} /> Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;
