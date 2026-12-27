import {
  Bell,
  Building2,
  ClipboardCheck,
  FilePlus,
  Files,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

const workspaceLinks = [
  { label: 'Overview', to: '/business', icon: LayoutDashboard, end: true },
  { label: 'My Businesses', to: '/business/businesses', icon: Building2, end: true },
  { label: 'Approval Checklist', to: '/business/checklist', icon: ClipboardCheck, end: true },
  { label: 'New Application', to: '/business/applications/new', icon: FilePlus, end: true },
  { label: 'My Applications', to: '/business/applications', icon: Files, end: true },
  { label: 'Documents', to: '/business/documents', icon: Files, end: true },
  { label: 'Compliance & Renewals', to: '/business/compliance', icon: ShieldCheck, end: true },
];

const accountLinks = [
  { label: 'Notifications', to: '/business/notifications', icon: Bell, end: true },
  { label: 'My Profile', to: '/business/profile', icon: UserRound, end: true },
];

function Sidebar({ variant = 'standard', isOpen = false, onClose, unreadCount = 0 }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  if (variant !== 'business') {
    return (
      <aside className="sidebar">
        <NavLink to="/business">Dashboard</NavLink>
        <NavLink to="/business/applications">Applications</NavLink>
        <NavLink to="/business/compliance">Compliance</NavLink>
      </aside>
    );
  }

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true, state: null });
  }

  function renderLinks(links) {
    return links.map(({ label, to, icon: Icon, end, badge }) => {
      const itemBadge = badge || (label === 'Notifications' && unreadCount > 0 ? unreadCount : null);

      return (
        <NavLink
          className={({ isActive }) => `business-nav-link${isActive ? ' business-nav-link--active' : ''}`}
          end={end}
          key={to}
          onClick={onClose}
          to={to}
        >
          <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
          <span>{label}</span>
          {itemBadge && <span className="sidebar-count">{itemBadge}</span>}
        </NavLink>
      );
    });
  }

  return (
    <aside aria-label="Business owner navigation" className={`business-sidebar${isOpen ? ' business-sidebar--open' : ''}`}>
      <div className="business-sidebar-brand">
        <NavLink aria-label="BizFlow overview" className="business-logo" onClick={onClose} to="/business">
          <span aria-hidden="true" className="business-logo-mark"><ShieldCheck size={19} strokeWidth={2.5} /></span>
          <span>BizFlow</span>
        </NavLink>
        <button aria-label="Close navigation" className="sidebar-close" onClick={onClose} type="button">
          <X aria-hidden="true" size={20} />
        </button>
      </div>

      <nav className="business-nav">
        <p className="business-nav-label">WORKSPACE</p>
        {renderLinks(workspaceLinks)}
        <p className="business-nav-label business-nav-label--account">ACCOUNT</p>
        {renderLinks(accountLinks)}
      </nav>

      <div className="business-sidebar-bottom">
        <div className="sidebar-security">
          <span aria-hidden="true"><ShieldCheck size={16} /></span>
          <div><strong>Secure workspace</strong><small>Your data is protected</small></div>
        </div>
        <button className="business-logout" onClick={handleLogout} type="button">
          <LogOut aria-hidden="true" size={17} />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
