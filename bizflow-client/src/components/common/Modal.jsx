import { useId } from 'react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap.js';

function Modal({ isOpen, title, children, onClose, className = '' }) {
  const titleId = useId();
  const dialogRef = useModalFocusTrap(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className={`modal ${className}`.trim()}
        onClick={(event) => event.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button aria-label="Close dialog" className="button" onClick={onClose} type="button">
            Close
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export default Modal;
