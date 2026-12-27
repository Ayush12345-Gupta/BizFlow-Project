import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, Building2, CheckCircle2, Clock3, FileText, RotateCw, Users, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getApplicationStatusLabel } from '../../data/applicationsDemoData.js';
import adminService, { formatAdminDate } from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

function AdminDashboard() {
  const { adminData } = useAdminWorkspace();
  const [dashboard, setDashboard] = useState(null);
  const [reports, setReports] = useState(null);
  const [recentApplications, setRecentApplications] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const didLoadRef = useRef(false);
  const timezone = adminData.settings.timezone;

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashboardData, reportsData, applicationsResult] = await Promise.all([
        adminService.getDashboard(),
        adminService.getReports(),
        adminService.getApplications({ limit: 5, sortBy: 'updatedAt', sortDir: 'desc' }),
      ]);
      setDashboard(dashboardData);
      setReports(reportsData);
      setRecentApplications(applicationsResult.applications || []);
    } catch (loadError) {
      setDashboard(null);
      setReports(null);
      setRecentApplications([]);
      setError(getApiErrorMessage(loadError, 'Unable to load admin dashboard. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (didLoadRef.current) return;
    didLoadRef.current = true;
    loadDashboard();
  }, [loadDashboard]);

  const dashboardStats = dashboard?.stats || {};
  const stats = [
    { label: 'Total users', value: dashboardStats.users ?? 0, icon: Users, tone: 'blue' },
    { label: 'Businesses', value: dashboardStats.businesses ?? 0, icon: Building2, tone: 'teal' },
    { label: 'Applications', value: dashboardStats.applications ?? 0, icon: FileText, tone: 'purple' },
    { label: 'Pending', value: dashboardStats.submitted ?? 0, icon: Clock3, tone: 'amber' },
    { label: 'Under review', value: dashboardStats.underReview ?? 0, icon: RotateCw, tone: 'blue' },
    { label: 'Approved', value: dashboardStats.approved ?? 0, icon: CheckCircle2, tone: 'green' },
    { label: 'Rejected', value: dashboardStats.rejected ?? 0, icon: XCircle, tone: 'red' },
    { label: 'Correction required', value: dashboardStats.correctionRequired ?? 0, icon: AlertTriangle, tone: 'amber' },
  ];
  const trend = (reports?.trends || []).map((item) => ({
    month: item.month,
    Submitted: item.Applications ?? 0,
    Approved: item.Approved ?? 0,
  }));
  const activity = (dashboard?.recentActivity || []).slice(0, 6).map((item) => ({
    id: item.id,
    at: item.at,
    title: item.action,
    detail: item.detail,
    actor: item.actor,
    applicationId: item.targetType === 'Application' && item.targetId ? item.targetId : null,
  }));
  const recentRows = recentApplications.slice(0, 5);

  return (
    <section className="admin-page">
      <AdminPageHeading title="Platform overview" description="A live summary of the BizFlow workspace." />
      <DemoNotice>Application counts and recent activity are calculated from live MongoDB records. Drafts are excluded from application totals.</DemoNotice>
      {error && <ErrorNotice>{error}</ErrorNotice>}

      {loading ? (
        <div className="admin-empty-state" role="status">
          <h3>Loading admin dashboard…</h3>
          <p>Fetching live metrics and recent activity from MongoDB.</p>
        </div>
      ) : !dashboard ? (
        <EmptyState
          title="Dashboard unavailable"
          description="Admin metrics could not be loaded right now. Please retry by refreshing the page."
        />
      ) : (
        <>
          <div className="admin-stat-grid">
            {stats.map(({ icon: Icon, label, tone, value }) => (
              <article className="admin-stat-card" key={label}>
                <span className={`admin-stat-icon admin-stat-icon--${tone}`}><Icon aria-hidden="true" size={19} /></span>
                <div><span>{label}</span><strong>{value}</strong><small>DATABASE</small></div>
              </article>
            ))}
          </div>
          <div className="admin-dashboard-grid">
            <section className="admin-panel admin-chart-panel">
              <div className="admin-panel-heading"><div><h3>Application trends</h3><p>Submissions and approvals by month</p></div><span className="admin-range-chip">Last 6 months</span></div>
              {trend.length === 0 ? (
                <p className="admin-muted">No monthly trend data is available yet.</p>
              ) : (
                <>
                  <div className="admin-chart">
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart data={trend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                        <CartesianGrid stroke="#edf1f7" strokeDasharray="4 4" vertical={false} />
                        <XAxis axisLine={false} dataKey="month" tick={{ fill: '#718096', fontSize: 12 }} tickLine={false} />
                        <YAxis allowDecimals={false} axisLine={false} tick={{ fill: '#718096', fontSize: 12 }} tickLine={false} />
                        <Tooltip />
                        <Bar dataKey="Submitted" fill="#3157d5" radius={[5, 5, 0, 0]} />
                        <Bar dataKey="Approved" fill="#22a77a" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="admin-chart-legend"><span><i className="legend-blue" />Submitted</span><span><i className="legend-green" />Approved</span></div>
                </>
              )}
            </section>
            <section className="admin-panel admin-activity-panel">
              <div className="admin-panel-heading"><div><h3>Recent activity</h3><p>Platform actions across all portals</p></div><Activity size={18} /></div>
              {activity.length ? (
                <ul className="admin-activity-list">
                  {activity.map((item) => (
                    <li key={item.id}>
                      <span className="admin-activity-dot" />
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.detail}</p>
                        <small>{item.actor} · {formatAdminDate(item.at, timezone)}</small>
                        {item.applicationId && (
                          <Link className="admin-text-link" to={`/admin/applications/${encodeURIComponent(item.applicationId)}`}>
                            View application <ArrowRight size={12} />
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="admin-muted">No recent activity recorded yet.</p>}
              <Link className="admin-text-link" to="/admin/audit-logs">View audit log <ArrowRight size={14} /></Link>
            </section>
          </div>
          <section className="admin-panel admin-recent-applications">
            <div className="admin-panel-heading"><div><h3>Recent applications</h3><p>Submitted records shared with the Business Owner and Officer portals</p></div><Link className="admin-text-link" to="/admin/applications">All applications <ArrowRight size={14} /></Link></div>
            {recentRows.length ? (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Application</th><th>Business</th><th>Department</th><th>Status</th><th>Updated</th></tr></thead>
                  <tbody>
                    {recentRows.map((record) => (
                      <tr key={record.id}>
                        <td>
                          <Link className="admin-application-row-link" to={`/admin/applications/${encodeURIComponent(record.id)}`}>
                            <strong>{record.id}</strong>
                          </Link>
                          <small>{record.approvalName || 'Application'}</small>
                        </td>
                        <td>{record.businessName || '—'}</td>
                        <td>{record.department || '—'}</td>
                        <td><span className={`admin-status admin-status--${record.status}`}>{getApplicationStatusLabel(record.status)}</span></td>
                        <td>{formatAdminDate(record.updatedAt || record.submittedAt, timezone, false)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="admin-muted">No submitted application records yet.</p>}
          </section>
        </>
      )}
    </section>
  );
}

export default AdminDashboard;
