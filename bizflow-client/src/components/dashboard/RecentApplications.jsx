import { ArrowUpRight, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatDate } from '../../utils/helpers.js';

function RecentApplications({ applications }) {
  return (
    <section aria-labelledby="recent-applications-title" className="dashboard-card recent-applications">
      <div className="dashboard-card-heading">
        <div>
          <h2 id="recent-applications-title">Recent Applications</h2>
          <p>Keep track of your latest submissions.</p>
        </div>
        <Link className="dashboard-text-link" to="/business/applications">
          View all <ArrowUpRight aria-hidden="true" size={15} />
        </Link>
      </div>

      {applications.length === 0 ? (
        <div className="dashboard-empty-state">
          <FileText aria-hidden="true" size={22} />
          <p>No applications match your search.</p>
          <span>Try a business name, application ID or approval type.</span>
        </div>
      ) : (
        <div className="applications-table-wrap">
          <table className="applications-table">
            <thead>
              <tr>
                <th scope="col">Application ID</th>
                <th scope="col">Business Name</th>
                <th scope="col">Approval Type</th>
                <th scope="col">Submission Date</th>
                <th scope="col">Current Status</th>
                <th scope="col"><span className="visually-hidden">View application</span></th>
              </tr>
            </thead>
            <tbody>
              {applications.map((application) => (
                <tr key={application.id}>
                  <td className="application-id">{application.id}</td>
                  <td className="application-business">{application.businessName}</td>
                  <td>{application.approvalType}</td>
                  <td>{formatDate(application.submittedAt)}</td>
                  <td>
                    <span className={`application-status application-status--${application.status}`}>
                      <span />
                      {application.statusLabel}
                    </span>
                  </td>
                  <td>
                    <Link
                      aria-label={`View application ${application.id}`}
                      className="application-view"
                      to={`/business/applications/${application.id}`}
                    >
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default RecentApplications;
