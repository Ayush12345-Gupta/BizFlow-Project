import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { isValidAuthUser } from '../services/authService.js';

function ProtectedRoute() {
  const { authLoading, isAuthenticated, user, signedOut } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="apps-loading" role="status">
        <span className="apps-loading-spinner" /> Restoring your session…
      </div>
    );
  }

  return isAuthenticated && isValidAuthUser(user)
    ? <Outlet />
    : <Navigate replace state={signedOut ? null : { from: location }} to="/login" />;
}

export default ProtectedRoute;
