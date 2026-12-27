function ChartCard({ title, children = 'Chart placeholder' }) {
  return (
    <section className="chart-card">
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

export default ChartCard;
