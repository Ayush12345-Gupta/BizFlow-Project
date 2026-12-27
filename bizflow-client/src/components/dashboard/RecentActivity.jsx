function RecentActivity({ items = [] }) {
  return (
    <section className="recent-activity">
      <h2>Recent activity</h2>
      {items.length > 0 ? (
        <ul>{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
      ) : (
        <p>Activity will appear here.</p>
      )}
    </section>
  );
}

export default RecentActivity;
