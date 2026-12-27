import {
  Activity,
  Bell,
  ClipboardCheck,
  FileCheck2,
  FileSearch,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Settings,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { getOfficerIdentity } from '../../services/officerReviewService.js';

const navigation = [
  { label: 'Overview', to: '/officer', icon: LayoutDashboard, end: true },
  { label: 'Assigned Applications', to: '/officer/applications', icon: ClipboardCheck },
  { label: 'Application Reviews', to: '/officer/reviews', icon: FileSearch },
  { label: 'Department Tasks', to: '/officer/tasks', icon: ListTodo },
  { label: 'Document Verification', to: '/officer/documents', icon: FileCheck2 },
  { label: 'Notifications', to: '/officer/notifications', icon: Bell },
  { label: 'Activity History', to: '/officer/activity', icon: Activity },
  { label: 'My Profile', to: '/officer/profile', icon: UserRound },
  { label: 'Settings', to: '/officer/settings', icon: Settings },
];

function OfficerSidebar({ isOpen, onClose }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const officer = getOfficerIdentity(user);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true, state: null });
  }

  return (
    <aside aria-label="Officer navigation" className={`officer-sidebar${isOpen ? ' officer-sidebar--open' : ''}`}>
      <div className="officer-sidebar-brand">
        <NavLink aria-label="BizFlow officer overview" className="officer-logo" onClick={onClose} to="/officer">
          <span aria-hidden="true" className="officer-logo-mark"><ShieldCheck size={19} strokeWidth={2.5} /></span>
          <span>BizFlow</span>
          <small>OFFICER</small>
        </NavLink>
        <button aria-label="Close officer navigation" className="officer-sidebar-close" onClick={onClose} type="button">
          <X aria-hidden="true" size={20} />
        </button>
      </div>

      <nav aria-label="Officer workspace" className="officer-nav">
        <p className="officer-nav-label">OFFICER WORKSPACE</p>
        {navigation.map(({ end, icon: Icon, label, to }) => (
          <NavLink
            className={({ isActive }) => `officer-nav-link${isActive ? ' officer-nav-link--active' : ''}`}
            end={end}
            key={to}
            onClick={onClose}
            to={to}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="officer-sidebar-bottom">
        <div className="officer-demo-identity">
          <span aria-hidden="true"><ShieldCheck size={16} /></span>
          <div>
            <strong>Officer workspace</strong>
            <small>{officer.department}</small>
          </div>
        </div>
        <button className="officer-logout" onClick={handleLogout} type="button">
          <LogOut aria-hidden="true" size={17} />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  );
}

export default OfficerSidebar;
