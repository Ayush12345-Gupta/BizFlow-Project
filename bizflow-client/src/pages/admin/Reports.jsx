import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import adminService from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

function Reports() {
  const { searchTerm = '' } = useAdminWorkspace();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [appliedRange, setAppliedRange] = useState({ dateFrom: '', dateTo: '' });

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (appliedRange.dateFrom) params.dateFrom = appliedRange.dateFrom;
      if (appliedRange.dateTo) params.dateTo = appliedRange.dateTo;
      const data = await adminService.getReports(params);
      setReport(data);
    } catch (loadError) {
      setReport(null);
      setError(getApiErrorMessage(loadError, 'Unable to load reports. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [appliedRange]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  function applyDateRange(event) {
    event.preventDefault();
    setAppliedRange({ dateFrom, dateTo });
  }

  function clearDateRange() {
    setDateFrom('');
    setDateTo('');
    setAppliedRange({ dateFrom: '', dateTo: '' });
  }

  const hasDateFilter = Boolean(appliedRange.dateFrom || appliedRange.dateTo);

  const summary = report?.summary || {};
  const departmentRows = (report?.departments || []).filter((department) => (
    !searchTerm || department.name.toLowerCase().includes(searchTerm.trim().toLowerCase())
  ));
  const trends = report?.trends || [];

  return (
    <section className="admin-page">
      <AdminPageHeading title="Reports & analytics" description="Application volume, department performance, and month-by-month trends." />
      <DemoNotice>These statistics are calculated from the shared application records in MongoDB. Performance values are descriptive and not official service-level results.</DemoNotice>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <form className="admin-date-filter" onSubmit={applyDateRange}>
        <label>From<input aria-label="Report start date" onChange={(event) => setDateFrom(event.target.value)} type="date" value={dateFrom} /></label>
        <label>To<input aria-label="Report end date" onChange={(event) => setDateTo(event.target.value)} type="date" value={dateTo} /></label>
        <button className="admin-button admin-button--primary admin-button--small" type="submit">Apply dates</button>
        {hasDateFilter && <button className="admin-button admin-button--secondary admin-button--small" onClick={clearDateRange} type="button">Clear dates</button>}
      </form>

      {loading ? (
        <div className="admin-empty-state" role="status">
          <h3>Loading reports…</h3>
          <p>Fetching application metrics from MongoDB.</p>
        </div>
      ) : !report ? (
        <EmptyState
          title="Reports unavailable"
          description="Analytics could not be loaded right now. Please retry by refreshing the page."
        />
      ) : (
        <>
          <div className="admin-report-summary">
            <article className="admin-panel"><span>Non-draft applications</span><strong>{summary.totalApplications ?? 0}</strong></article>
            <article className="admin-panel"><span>Recorded decisions</span><strong>{summary.decided ?? 0}</strong></article>
            <article className="admin-panel"><span>Departments</span><strong>{summary.departments ?? 0}</strong></article>
          </div>
          <section className="admin-panel admin-chart-panel">
            <div className="admin-panel-heading"><div><h3>Monthly application trend</h3><p>Submissions by month, based on the shared records{hasDateFilter ? ' within the selected date range' : ''}</p></div><span className="admin-range-chip">{hasDateFilter ? '6 months ending selected range' : 'Last 6 months'}</span></div>
            {trends.length === 0 ? (
              <p className="admin-muted">No monthly trend data is available yet.</p>
            ) : (
              <div className="admin-chart admin-chart--report">
                <ResponsiveContainer height="100%" width="100%">
                  <BarChart data={trends} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#edf1f7" strokeDasharray="4 4" vertical={false} />
                    <XAxis axisLine={false} dataKey="month" tick={{ fill: '#718096', fontSize: 12 }} tickLine={false} />
                    <YAxis allowDecimals={false} axisLine={false} tick={{ fill: '#718096', fontSize: 12 }} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="Applications" fill="#3157d5" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
          <section className="admin-panel">
            <div className="admin-panel-heading"><div><h3>Department performance</h3><p>Application counts grouped by current department name</p></div></div>
            {departmentRows.length ? (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Department</th><th>Total</th><th>Pending</th><th>Approved</th><th>Rejected</th><th>Decision rate</th></tr></thead>
                  <tbody>
                    {departmentRows.map((department) => (
                      <tr key={department.name}>
                        <td><strong>{department.name}</strong></td>
                        <td>{department.applications}</td>
                        <td>{department.pending}</td>
                        <td>{department.approved}</td>
                        <td>{department.rejected}</td>
                        <td><div className="admin-progress-cell"><span>{department.completion}%</span><i><b style={{ width: `${department.completion}%` }} /></i></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title="No department records" description="Add departments or adjust your search to see performance data." />}
          </section>
        </>
      )}
    </section>
  );
}

export default Reports;
