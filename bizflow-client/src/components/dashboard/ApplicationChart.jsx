import { Pie, PieChart, ResponsiveContainer, Tooltip, Cell } from 'recharts';

function ApplicationChart({ data }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <section aria-labelledby="application-chart-title" className="dashboard-card application-chart-card">
      <div className="dashboard-card-heading">
        <div>
          <h2 id="application-chart-title">Application Status</h2>
          <p>A snapshot of applications across all businesses.</p>
        </div>
        <span className="chart-period">All time</span>
      </div>
      <div className="application-chart-body">
        <div className="application-donut">
          <ResponsiveContainer height="100%" width="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                innerRadius={66}
                nameKey="name"
                outerRadius={88}
                paddingAngle={3}
                stroke="none"
              >
                {data.map((entry) => <Cell fill={entry.color} key={entry.name} />)}
              </Pie>
              <Tooltip
                contentStyle={{
                  border: '1px solid #e5eaf1',
                  borderRadius: '9px',
                  boxShadow: '0 8px 24px rgb(20 45 78 / 10%)',
                  fontSize: '12px',
                }}
                formatter={(value, name) => [`${value} applications`, name]}
              />
            </PieChart>
          </ResponsiveContainer>
          <div aria-hidden="true" className="donut-center">
            <strong>{total}</strong>
            <span>Applications</span>
          </div>
        </div>
        <ul className="chart-legend">
          {data.map((item) => (
            <li key={item.name}>
              <span className="chart-legend-label"><i style={{ backgroundColor: item.color }} />{item.name}</span>
              <strong>{item.value}</strong>
              <span className="chart-legend-percent">{total ? Math.round((item.value / total) * 100) : 0}%</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default ApplicationChart;
