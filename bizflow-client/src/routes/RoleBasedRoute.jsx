import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { getRoleHomePath, isValidAuthUser } from '../services/authService.js';

function RoleBasedRoute({ allowedRoles = [] }) {
  const { authLoading, isAuthenticated, user } = useAuth();

  if (authLoading) {
    return (
      <div className="apps-loading" role="status">
        <span className="apps-loading-spinner" /> Loading workspace…
      </div>
    );
  }

  if (!isAuthenticated || !isValidAuthUser(user)) return <Navigate replace to="/login" />;
  if (!allowedRoles.includes(user.role)) return <Navigate replace to={getRoleHomePath(user)} />;

  return <Outlet />;
}

export default RoleBasedRoute;
