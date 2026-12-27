import { AlertCircle, CheckCircle2, Clock3, Files, ListChecks, RotateCw, ShieldAlert } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { APPLICATION_STATUSES, getApplicationStatusLabel, formatAppDate } from '../../data/applicationsDemoData.js';
import { DEMO_OFFICER_SLA_DAYS } from '../../data/officerDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import {
  getApplicationPriority,
  getApplicationSla,
  getOfficerIdentity,
  getOfficerActivity,
  getOfficerWorkload,
} from '../../services/officerReviewService.js';

const STAT_CARDS = [
  { key: 'assigned', label: 'Assigned Applications', icon: Files, tone: 'blue' },
  { key: 'pending', label: 'Pending Review', icon: Clock3, tone: 'amber' },
  { key: 'underReview', label: 'Under Review', icon: RotateCw, tone: 'violet' },
  { key: 'approved', label: 'Approved', icon: CheckCircle2, tone: 'green' },
  { key: 'rejected', label: 'Rejected', icon: ShieldAlert, tone: 'rose' },
  { key: 'overdue', label: 'Overdue Applications', icon: AlertCircle, tone: 'red' },
  { key: 'attention', label: 'Requiring Attention', icon: ListChecks, tone: 'orange' },
];

function OfficerDashboard() {
  const { applications } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const officerWorkload = getOfficerWorkload(applications || [], officer.id);
  const activeApplications = officerWorkload.filter((application) => ![
    APPLICATION_STATUSES.APPROVED,
    APPLICATION_STATUSES.REJECTED,
  ].includes(application.status));
  const stats = {
    assigned: officerWorkload.length,
    pending: officerWorkload.filter((application) => application.status === APPLICATION_STATUSES.SUBMITTED).length,
    underReview: officerWorkload.filter((application) => application.status === APPLICATION_STATUSES.UNDER_REVIEW).length,
    approved: officerWorkload.filter((application) => application.status === APPLICATION_STATUSES.APPROVED).length,
    rejected: officerWorkload.filter((application) => application.status === APPLICATION_STATUSES.REJECTED).length,
    overdue: activeApplications.filter((application) => getApplicationSla(application).state === 'overdue').length,
    attention: officerWorkload.filter((application) => application.status === APPLICATION_STATUSES.ACTION_REQUIRED).length,
  };
  const urgentApplications = [...activeApplications]
    .sort((left, right) => {
      const stateOrder = { overdue: 0, approaching: 1, 'on-track': 2, unknown: 3 };
      const leftSla = getApplicationSla(left);
      const rightSla = getApplicationSla(right);
      return stateOrder[leftSla.state] - stateOrder[rightSla.state]
        || (leftSla.deadlineAt?.getTime() || Infinity) - (rightSla.deadlineAt?.getTime() || Infinity);
    })
    .slice(0, 5);
  const recentActivity = getOfficerActivity(officerWorkload).slice(0, 6);

  if (!Array.isArray(applications)) {
    return <div aria-live="polite" className="officer-loading" role="status">Loading shared application records…</div>;
  }

  return (
    <div className="officer-dashboard-page">
      <div className="officer-demo-banner" role="note">
        <ShieldAlert aria-hidden="true" size={18} />
        <p><strong>OFFICER WORKSPACE</strong> — Records, assignments, SLA dates and review actions are stored in the shared workspace. No decision is sent to a government department.</p>
        <span>SLA target: {DEMO_OFFICER_SLA_DAYS} calendar days</span>
      </div>

      <section aria-label="Officer application statistics" className="officer-stats-grid">
        {STAT_CARDS.map(({ icon: Icon, key, label, tone }) => (
          <article className={`officer-stat-card officer-stat-card--${tone}`} key={key}>
            <span className="officer-stat-icon"><Icon aria-hidden="true" size={19} /></span>
            <div><span>{label}</span><strong>{stats[key]}</strong></div>
          </article>
        ))}
      </section>

      <div className="officer-dashboard-grid">
        <section aria-labelledby="officer-urgent-title" className="officer-panel">
          <div className="officer-panel-heading">
            <div>
              <span className="officer-eyebrow">WORK QUEUE</span>
              <h2 id="officer-urgent-title">Priority review queue</h2>
              <p>Applications are ordered by the SLA deadline.</p>
            </div>
            <Link className="officer-text-link" to="/officer/applications">View all applications</Link>
          </div>
          {urgentApplications.length === 0 ? (
            <div className="officer-empty-state">
              <CheckCircle2 aria-hidden="true" size={23} />
              <strong>All caught up</strong>
              <span>No active applications are waiting for review.</span>
            </div>
          ) : (
            <div className="officer-queue-list">
              {urgentApplications.map((application) => {
                const sla = getApplicationSla(application);
                const priority = getApplicationPriority(application);
                return (
                  <Link
                    className="officer-queue-item"
                    key={application.id}
                    to={`/officer/applications/${encodeURIComponent(application.id)}/review`}
                  >
                    <span className={`officer-queue-priority officer-queue-priority--${priority}`} aria-hidden="true" />
                    <span className="officer-queue-copy">
                      <strong>{application.approvalName || 'Approval application'}</strong>
                      <small>{application.businessName || 'Business not recorded'} · {application.id}</small>
                    </span>
                    <span className={`officer-sla officer-sla--${sla.state}`}>{sla.label}</span>
                    <span className={`officer-status-badge officer-status-badge--${application.status}`}>
                      {getApplicationStatusLabel(application.status)}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="officer-activity-title" className="officer-panel">
          <div className="officer-panel-heading">
            <div>
              <span className="officer-eyebrow">AUDIT TRAIL</span>
              <h2 id="officer-activity-title">Recent officer activity</h2>
              <p>Recent workflow events from shared applications.</p>
            </div>
          </div>
          {recentActivity.length === 0 ? (
            <div className="officer-empty-state">
              <Clock3 aria-hidden="true" size={23} />
              <strong>No activity recorded</strong>
              <span>Application updates will appear here.</span>
            </div>
          ) : (
            <ol className="officer-activity-list">
              {recentActivity.map((activity) => (
                <li key={activity.id}>
                  <span className="officer-activity-marker" />
                  <div>
                    <strong>{activity.action}</strong>
                    <p>{activity.businessName} · {activity.applicationId}</p>
                    <small>{activity.actor} · {formatAppDate(activity.at)}</small>
                  </div>
                  <Link
                    aria-label={`Review application ${activity.applicationId}`}
                    className="officer-activity-link"
                    to={`/officer/applications/${encodeURIComponent(activity.applicationId)}/review`}
                  >
                    Open
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

export default OfficerDashboard;
