import { ArrowUpRight, CalendarClock, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatDate } from '../../utils/helpers.js';

function getDaysRemaining(dateValue) {
  const [year, month, day] = dateValue.split('-').map(Number);
  const expiryDate = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  return Math.max(0, Math.ceil((expiryDate - today) / 86_400_000));
}

function UpcomingRenewals({ renewals }) {
  return (
    <section aria-labelledby="upcoming-renewals-title" className="dashboard-card renewals-card">
      <div className="dashboard-card-heading">
        <div>
          <h2 id="upcoming-renewals-title">Upcoming Renewals</h2>
          <p>Stay ahead of important expiry dates.</p>
        </div>
        <Link aria-label="View all compliance items" className="card-icon-link" to="/business/compliance">
          <ArrowUpRight aria-hidden="true" size={17} />
        </Link>
      </div>

      <div className="renewal-list">
        {renewals.length === 0 ? (
          <p className="renewal-empty">No upcoming renewals in the next 90 days.</p>
        ) : renewals.map((renewal) => {
          const daysRemaining = getDaysRemaining(renewal.expiresOn);

          return (
            <article className="renewal-item" key={renewal.id}>
              <div aria-hidden="true" className="renewal-icon"><CalendarClock size={17} /></div>
              <div className="renewal-copy">
                <strong>{renewal.licenceName}</strong>
                <span>{renewal.businessName}</span>
                <small>Expires {formatDate(renewal.expiresOn)}</small>
              </div>
              <div className={`renewal-days${daysRemaining <= 30 ? ' renewal-days--soon' : ''}`}>
                <strong>{daysRemaining}</strong>
                <span>days</span>
              </div>
              <Link
                aria-label={`View ${renewal.licenceName} renewal`}
                className="renewal-open"
                to="/business/compliance"
              >
                <ChevronRight aria-hidden="true" size={17} />
              </Link>
            </article>
          );
        })}
      </div>
      <Link className="renewals-footer-link" to="/business/compliance">
        View compliance calendar <ArrowUpRight aria-hidden="true" size={14} />
      </Link>
    </section>
  );
}

export default UpcomingRenewals;
