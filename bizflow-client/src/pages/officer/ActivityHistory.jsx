import { useMemo, useState } from 'react';
import { Activity, Search } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { formatAppDate } from '../../data/applicationsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import { getOfficerActivity, getOfficerIdentity, getOfficerWorkload } from '../../services/officerReviewService.js';
import { matchesSearchTerms } from '../../utils/helpers.js';

function ActivityHistory() {
  const { applications = [], searchTerm = '' } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const [localSearch, setLocalSearch] = useState('');
  const workload = useMemo(() => getOfficerWorkload(applications, officer.id), [applications, officer.id]);
  const events = getOfficerActivity(workload).filter((event) => (
    matchesSearchTerms([
      event.applicationId,
      event.businessName,
      event.approvalName,
      event.actor,
      event.action,
      event.detail,
    ], searchTerm, localSearch)
  ));

  return (
    <section aria-labelledby="officer-activity-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">AUDIT TRAIL</span>
          <h2 id="officer-activity-title">Activity History</h2>
          <p>Review actions and application status events from the shared workspace.</p>
        </div>
        <span className="officer-demo-pill">ACTIVITY HISTORY</span>
      </header>
      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <Activity aria-hidden="true" size={17} />
        <p>History is loaded from shared application activity. Private internal note contents are excluded from this view and from business-owner timelines.</p>
      </div>
      <div className="officer-filter-panel officer-history-filter">
        <label className="officer-module-search">
          <Search aria-hidden="true" size={17} />
          <span className="officer-sr-only">Search activity history</span>
          <input onChange={(event) => setLocalSearch(event.target.value)} placeholder="Search application, action or officer" value={localSearch} />
        </label>
        <span className="officer-result-count">{events.length} events</span>
      </div>

      {events.length === 0 ? (
        <div className="officer-empty-state officer-empty-panel">
          <Activity aria-hidden="true" size={26} />
          <strong>{workload.length ? 'No matching activity' : 'No activity recorded yet'}</strong>
          <span>{workload.length ? 'Try another search.' : 'Review and status events will appear here.'}</span>
        </div>
      ) : (
        <ol className="officer-activity-timeline">
          {events.map((event) => (
            <li key={event.id}>
              <span aria-hidden="true" className="officer-activity-timeline-marker" />
              <article>
                <div className="officer-inbox-title-row"><strong>{event.action}</strong><time dateTime={event.at}>{formatAppDate(event.at)}</time></div>
                <p>{event.detail || 'No additional details were recorded.'}</p>
                <div className="officer-activity-meta">
                  <span>{event.actor || 'Workflow'}</span>
                  <span>{event.applicationId} · {event.businessName || event.approvalName || 'Business not recorded'}</span>
                  <Link to={`/officer/applications/${encodeURIComponent(event.applicationId)}/review`}>Open application</Link>
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default ActivityHistory;
