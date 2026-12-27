function StatCard({ label, value, detail, icon: Icon, tone = 'blue' }) {
  return (
    <article className={`stat-card stat-card--${tone}`}>
      <div className="stat-card-heading">
        <span>{label}</span>
        {Icon && <span aria-hidden="true" className="stat-card-icon"><Icon size={18} /></span>}
      </div>
      <strong className="stat-card-value">{value}</strong>
      <p className="stat-card-detail">{detail}</p>
    </article>
  );
}

export default StatCard;
