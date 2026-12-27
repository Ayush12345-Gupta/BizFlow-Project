function Loader({ label = 'Loading' }) {
  return (
    <div aria-label={label} aria-live="polite" className="loader" role="status">
      {label}…
    </div>
  );
}

export default Loader;
