import { Bell, Menu, Search, ShieldCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

const SEARCHABLE_PATHS = new Set([
  '/admin/applications',
  '/admin/users',
  '/admin/departments',
  '/admin/approvals',
  '/admin/workflows',
  '/admin/reports',
  '/admin/audit-logs',
  '/admin/notifications',
]);

const pageTitles = {
  '/admin': 'Overview',
  '/admin/users': 'Manage Users',
  '/admin/departments': 'Manage Departments',
  '/admin/approvals': 'Approval Catalogue',
  '/admin/workflows': 'Workflow Management',
  '/admin/applications': 'All Applications',
  '/admin/reports': 'Reports & Analytics',
  '/admin/audit-logs': 'Audit Logs',
  '/admin/notifications': 'Notifications',
  '/admin/profile': 'My Profile',
  '/admin/settings': 'Settings',
};

function AdminHeader({ searchTerm, onSearchChange, isSidebarOpen, onMenuClick }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const name = user?.name || 'Administrator';
  const initials = name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const pageTitle = pageTitles[pathname]
    || (pathname.startsWith('/admin/applications/') ? 'Application Details' : 'Admin Portal');
  const showSearch = SEARCHABLE_PATHS.has(pathname);

  return (
    <header className="admin-header">
      <div className="admin-header-title">
        <button
          aria-expanded={isSidebarOpen}
          aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="admin-menu-toggle"
          onClick={onMenuClick}
          type="button"
        ><Menu size={20} /></button>
        <div><h1>{pageTitle}</h1><p>Platform administration</p></div>
      </div>
      {showSearch && <label className="admin-search"><Search aria-hidden="true" size={16} /><input aria-label="Search this page" onChange={(event) => onSearchChange(event.target.value)} placeholder="Search this page..." type="search" value={searchTerm} /></label>}
      <div className="admin-header-actions">
        <Link aria-label="View notifications" className="admin-header-icon" title="Notifications" to="/admin/notifications"><Bell size={18} /></Link>
        <Link className="admin-user-chip" to="/admin/profile">
          <span aria-hidden="true" className="admin-avatar">{initials || <ShieldCheck size={17} />}</span>
          <span><strong>{name}</strong><small>Administrator</small></span>
        </Link>
      </div>
    </header>
  );
}

export default AdminHeader;
