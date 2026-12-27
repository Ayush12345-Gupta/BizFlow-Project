import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

export function useAdminWorkspace() {
  const context = useOutletContext();
  const { user } = useAuth();
  return { ...context, currentUser: user };
}

export function AdminPageHeading({ eyebrow = 'PLATFORM ADMINISTRATION', title, description, action }) {
  return (
    <header className="admin-page-heading">
      <div><span className="admin-eyebrow">{eyebrow}</span><h2>{title}</h2><p>{description}</p></div>
      {action && <div className="admin-page-heading-action">{action}</div>}
    </header>
  );
}

export function DemoNotice({ children = 'Records shown here are read from the shared BizFlow database.' }) {
  return <aside className="admin-demo-notice" role="note"><span>LIVE DATA</span><p>{children}</p></aside>;
}

export function EmptyState({ title, description, action }) {
  return <div className="admin-empty-state"><span aria-hidden="true">—</span><h3>{title}</h3><p>{description}</p>{action}</div>;
}

export function ErrorNotice({ children }) {
  return children ? <p className="admin-error" role="alert">{children}</p> : null;
}

export function FormActions({ onCancel, submitLabel = 'Save changes' }) {
  return <div className="admin-form-actions"><button className="admin-button admin-button--secondary" onClick={onCancel} type="button">Cancel</button><button className="admin-button admin-button--primary" type="submit">{submitLabel}</button></div>;
}
