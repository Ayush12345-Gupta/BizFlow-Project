function FormField({ label, htmlFor, children, hint }) {
  return (
    <div className="form-field">
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {hint && <small>{hint}</small>}
    </div>
  );
}

export default FormField;
