function Input({
  label,
  id,
  leadingIcon: LeadingIcon,
  trailing,
  error,
  hint,
  className = '',
  ...props
}) {
  const describedBy = [props['aria-describedby'], error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className={`form-control ${className}`.trim()}>
      {label && <label className="form-label" htmlFor={id}>{label}</label>}
      <div className={`input-shell${error ? ' input-shell--error' : ''}`}>
        {LeadingIcon && <LeadingIcon aria-hidden="true" className="input-icon" size={18} />}
        <input
          aria-describedby={describedBy}
          aria-invalid={Boolean(error)}
          className="form-input"
          id={id}
          {...props}
        />
        {trailing}
      </div>
      {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

export default Input;
