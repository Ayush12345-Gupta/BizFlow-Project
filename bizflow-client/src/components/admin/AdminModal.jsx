import { X } from 'lucide-react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap.js';

function AdminModal({ title, onClose, children, wide = false }) {
  const dialogRef = useModalFocusTrap(true, onClose);

  return (
    <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} role="presentation">
      <section aria-modal="true" className={`admin-modal${wide ? ' admin-modal--wide' : ''}`} ref={dialogRef} role="dialog" aria-label={title} tabIndex={-1}>
        <header className="admin-modal-header"><h2>{title}</h2><button aria-label="Close dialog" className="admin-icon-button" onClick={onClose} type="button"><X size={18} /></button></header>
        {children}
      </section>
    </div>
  );
}

export default AdminModal;
