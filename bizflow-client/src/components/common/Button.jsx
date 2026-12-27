function Button({
  children,
  type = 'button',
  className = '',
  state = 'normal',
  ...props
}) {
  const isDisabled = props.disabled || state === 'loading';

  return (
    <button
      aria-busy={state === 'loading'}
      className={`button ${className} button-state--${state}`.trim()}
      disabled={isDisabled}
      type={type}
      {...props}
    >
      {state === 'loading' && <span aria-hidden="true" className="button-spinner" />}
      {children}
    </button>
  );
}

export default Button;
