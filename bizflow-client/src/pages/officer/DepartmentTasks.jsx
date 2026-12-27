import { CheckCircle2, Clock3, FileText } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { APPLICATION_STATUSES, getApplicationStatusLabel } from '../../data/applicationsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import { getApplicationSla, getOfficerIdentity, getOfficerWorkload } from '../../services/officerReviewService.js';

function DepartmentTasks() {
  const { applications } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const activeApplications = getOfficerWorkload(applications || [], officer.id)
    .filter((application) => ![
      APPLICATION_STATUSES.APPROVED,
      APPLICATION_STATUSES.REJECTED,
    ].includes(application.status))
    .sort((left, right) => {
      const leftSla = getApplicationSla(left);
      const rightSla = getApplicationSla(right);
      const order = { overdue: 0, approaching: 1, 'on-track': 2, unknown: 3, 'not-applicable': 4 };
      return order[leftSla.state] - order[rightSla.state]
        || (leftSla.deadlineAt?.getTime() || Infinity) - (rightSla.deadlineAt?.getTime() || Infinity);
    });

  return (
    <section aria-labelledby="department-tasks-title" className="officer-page">
      <div className="officer-page-intro">
        <div>
          <span className="officer-eyebrow">DAILY WORKLOAD</span>
          <h2 id="department-tasks-title">Department tasks</h2>
          <p>Review tasks are derived from the shared application records.</p>
        </div>
        <span className="officer-demo-pill">SLA TRACKING</span>
      </div>
      {activeApplications.length === 0 ? (
        <div className="officer-empty-state officer-empty-panel">
          <CheckCircle2 aria-hidden="true" size={25} />
          <strong>No open review tasks</strong>
          <span>There are no active applications in the current workload.</span>
        </div>
      ) : (
        <ol className="officer-task-list">
          {activeApplications.map((application) => {
            const sla = getApplicationSla(application);
            const taskLabel = application.status === APPLICATION_STATUSES.ACTION_REQUIRED
              ? 'Check for owner response'
              : 'Review submitted application';
            return (
              <li key={application.id}>
                <span className={`officer-task-icon officer-task-icon--${sla.state}`}><FileText aria-hidden="true" size={18} /></span>
                <div className="officer-task-copy">
                  <strong>{taskLabel}</strong>
                  <span>{application.approvalName} · {application.businessName}</span>
                  <small>{application.id} · {getApplicationStatusLabel(application.status)}</small>
                </div>
                <span className={`officer-sla officer-sla--${sla.state}`}><Clock3 aria-hidden="true" size={14} /> {sla.label}</span>
                <Link className="officer-review-link" to={`/officer/applications/${encodeURIComponent(application.id)}/review`}>Open task</Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default DepartmentTasks;
