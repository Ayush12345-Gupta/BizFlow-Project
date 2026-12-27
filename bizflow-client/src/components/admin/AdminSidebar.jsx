import {
  Activity, BarChart3, Bell, Building2, ClipboardList, GitBranch, LayoutDashboard,
  Files, LogOut, Settings, ShieldCheck, Users, UserRound, X,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

const links = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'All Applications', to: '/admin/applications', icon: Files },
  { label: 'Manage Users', to: '/admin/users', icon: Users },
  { label: 'Manage Departments', to: '/admin/departments', icon: Building2 },
  { label: 'Approval Catalogue', to: '/admin/approvals', icon: ClipboardList },
  { label: 'Workflow Management', to: '/admin/workflows', icon: GitBranch },
  { label: 'Reports & Analytics', to: '/admin/reports', icon: BarChart3 },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: Activity },
  { label: 'Notifications', to: '/admin/notifications', icon: Bell },
  { label: 'My Profile', to: '/admin/profile', icon: UserRound },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
];

function AdminSidebar({ isOpen, onClose }) {
  const { logout: signOut } = useAuth();
  const navigate = useNavigate();

  async function logout() {
    await signOut();
    navigate('/login', { replace: true, state: null });
  }

  return (
    <aside aria-label="Admin navigation" className={`admin-sidebar${isOpen ? ' admin-sidebar--open' : ''}`}>
      <div className="admin-sidebar-brand">
        <NavLink aria-label="BizFlow admin overview" className="admin-logo" onClick={onClose} to="/admin">
          <span className="admin-logo-mark"><ShieldCheck size={19} strokeWidth={2.5} /></span>
          <span>BizFlow</span><small>ADMIN</small>
        </NavLink>
        <button aria-label="Close navigation" className="admin-sidebar-close" onClick={onClose} type="button"><X size={19} /></button>
      </div>
      <nav aria-label="Admin workspace" className="admin-nav">
        <p className="admin-nav-label">ADMIN WORKSPACE</p>
        {links.map(({ end, icon: Icon, label, to }) => (
          <NavLink
            className={({ isActive }) => `admin-nav-link${isActive ? ' admin-nav-link--active' : ''}`}
            end={end}
            key={to}
            onClick={onClose}
            to={to}
          >
            <Icon aria-hidden="true" size={17} strokeWidth={1.9} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="admin-sidebar-bottom">
        <div className="admin-demo-identity"><ShieldCheck size={16} /><span><strong>LIVE WORKSPACE</strong><small>Connected to MongoDB</small></span></div>
        <button className="admin-logout" onClick={logout} type="button"><LogOut size={17} /><span>Logout</span></button>
      </div>
    </aside>
  );
}

export default AdminSidebar;
