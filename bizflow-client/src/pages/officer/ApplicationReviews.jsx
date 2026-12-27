import { useMemo, useState } from 'react';
import { ArrowUpRight, ClipboardCheck, FileSearch, Search } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { APPLICATION_STATUSES, formatAppDate, getApplicationStatusLabel } from '../../data/applicationsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import {
  getApplicationPriority,
  getApplicationSla,
  getOfficerIdentity,
  getOfficerWorkload,
} from '../../services/officerReviewService.js';

const QUEUE_STATUSES = [
  APPLICATION_STATUSES.SUBMITTED,
  APPLICATION_STATUSES.UNDER_REVIEW,
  APPLICATION_STATUSES.ACTION_REQUIRED,
];

function ApplicationReviews() {
  const { applications = [], searchTerm = '' } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [localSearch, setLocalSearch] = useState('');
  const workload = useMemo(() => getOfficerWorkload(applications, officer.id), [applications, officer.id]);
  const reviewQueue = workload.filter((application) => QUEUE_STATUSES.includes(application.status));
  const departments = [...new Set(reviewQueue.map(({ department }) => department).filter(Boolean))].sort();
  const rows = [...reviewQueue]
    .filter((application) => statusFilter === 'all' || application.status === statusFilter)
    .filter((application) => departmentFilter === 'all' || application.department === departmentFilter)
    .filter((application) => matchesSearchTerms([
      application.id,
      application.businessName,
      application.approvalName,
      application.department,
    ], searchTerm, localSearch))
    .sort((left, right) => {
      const priorityRank = { high: 0, medium: 1, normal: 2 };
      return priorityRank[getApplicationPriority(left)] - priorityRank[getApplicationPriority(right)]
        || Date.parse(left.submittedAt || 0) - Date.parse(right.submittedAt || 0);
    });

  return (
    <section aria-labelledby="officer-reviews-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">REVIEW WORKSPACE</span>
          <h2 id="officer-reviews-title">Application Reviews</h2>
          <p>Work through submitted records and continue decisions in the shared application review.</p>
        </div>
        <span className="officer-demo-pill">REVIEW QUEUE</span>
      </header>

      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <ClipboardCheck aria-hidden="true" size={17} />
        <p>Review statuses and officer remarks update the shared application record. They are not official government decisions.</p>
      </div>

      <div className="officer-summary-grid officer-module-summary">
        <article className="officer-stat-card"><span>Awaiting review</span><strong>{reviewQueue.length}</strong><small>Assigned and open records</small></article>
        <article className="officer-stat-card"><span>Submitted</span><strong>{reviewQueue.filter(({ status }) => status === APPLICATION_STATUSES.SUBMITTED).length}</strong><small>Not yet moved to review</small></article>
        <article className="officer-stat-card"><span>Under review</span><strong>{reviewQueue.filter(({ status }) => status === APPLICATION_STATUSES.UNDER_REVIEW).length}</strong><small>Currently being assessed</small></article>
        <article className="officer-stat-card"><span>Corrections requested</span><strong>{reviewQueue.filter(({ status }) => status === APPLICATION_STATUSES.ACTION_REQUIRED).length}</strong><small>Owner action required</small></article>
      </div>

      <section aria-label="Review queue filters" className="officer-filter-panel">
        <label className="officer-module-search">
          <Search aria-hidden="true" size={17} />
          <span className="officer-sr-only">Search review queue</span>
          <input onChange={(event) => setLocalSearch(event.target.value)} placeholder="Search ID, business or approval" value={localSearch} />
        </label>
        <label>
          <span>Status</span>
          <select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
            <option value="all">All review statuses</option>
            {QUEUE_STATUSES.map((status) => <option key={status} value={status}>{getApplicationStatusLabel(status)}</option>)}
          </select>
        </label>
        <label>
          <span>Department</span>
          <select onChange={(event) => setDepartmentFilter(event.target.value)} value={departmentFilter}>
            <option value="all">All departments</option>
            {departments.map((department) => <option key={department} value={department}>{department}</option>)}
          </select>
        </label>
        <span className="officer-result-count">{rows.length} of {reviewQueue.length} records</span>
      </section>

      {rows.length === 0 ? (
        <div className="officer-empty-state officer-empty-panel">
          <FileSearch aria-hidden="true" size={26} />
          <strong>{reviewQueue.length === 0 ? 'No applications awaiting review' : 'No matching applications'}</strong>
          <span>{reviewQueue.length === 0 ? 'Newly assigned and open applications will appear here.' : 'Try a different search term or filter.'}</span>
        </div>
      ) : (
        <div className="officer-table-panel">
          <div className="officer-table-scroll">
            <table className="officer-table">
              <thead><tr><th>Application</th><th>Business and approval</th><th>Department</th><th>Submitted</th><th>Priority / SLA</th><th>Status</th><th><span className="officer-sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((application) => {
                  const priority = getApplicationPriority(application);
                  const sla = getApplicationSla(application);
                  const previousRemark = application.officerRemarks?.at(-1)?.text;
                  return (
                    <tr key={application.id}>
                      <td><strong>{application.id}</strong></td>
                      <td>
                        <strong>{application.businessName || 'Business not recorded'}</strong>
                        <span className="officer-table-subtext">{application.approvalName || 'Approval not recorded'}</span>
                        {previousRemark && <span className="officer-table-subtext">Last remark: {previousRemark}</span>}
                      </td>
                      <td>{application.department || 'Not recorded'}</td>
                      <td>{formatAppDate(application.submittedAt)}</td>
                      <td><span className={`officer-priority-badge officer-priority-badge--${priority}`}>{priority}</span><span className={`officer-sla-label officer-sla-label--${sla.state}`}>{sla.label}</span></td>
                      <td><span className={`officer-status-badge officer-status-badge--${application.status}`}>{getApplicationStatusLabel(application.status)}</span></td>
                      <td><Link aria-label={`Review ${application.id}`} className="officer-secondary-button officer-table-action" to={`/officer/applications/${encodeURIComponent(application.id)}/review`}>Review <ArrowUpRight aria-hidden="true" size={15} /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export default ApplicationReviews;
