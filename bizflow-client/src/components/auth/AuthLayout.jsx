import { Outlet } from 'react-router-dom';
import BrandPanel from './BrandPanel.jsx';

function AuthLayout() {
  return (
    <main className="auth-page">
      <BrandPanel />
      <section className="auth-main">
        <Outlet />
      </section>
    </main>
  );
}

export default AuthLayout;
