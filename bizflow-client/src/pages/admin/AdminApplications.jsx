import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_OPTIONS,
  getApplicationStatusLabel,
  formatAppDate,
} from '../../data/applicationsDemoData.js';
import adminService, { formatAdminDate } from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

const PAGE_SIZE = 25;
const SUBMITTED_STATUS_OPTIONS = APPLICATION_STATUS_OPTIONS.filter(
  ({ value }) => value !== APPLICATION_STATUSES.DRAFT,
);

function getAssignedOfficer(application, users) {
  const assignedId = application.assignedOfficerId || application.assignedToId;
  const officer = assignedId
    ? users.find((user) => user.id === assignedId || user.userId === assignedId)
    : null;
  return application.assignedOfficerName
    || application.assignedToName
    || officer?.name
    || (typeof application.assignedTo === 'string' && application.assignedTo !== assignedId
      ? application.assignedTo
      : 'Unassigned');
}

function AdminApplications() {
  const {
    adminData,
    applicationStorageError,
    searchTerm = '',
  } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const departments = useMemo(
    () => (Array.isArray(adminData.departments) ? adminData.departments : [])
      .map((department) => department.name)
      .filter(Boolean)
      .sort(),
    [adminData.departments],
  );
  const combinedSearch = `${query} ${searchTerm}`.trim();

  useEffect(() => {
    setPage(1);
  }, [query, searchTerm, statusFilter, departmentFilter]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setLoadError('');
      try {
        const result = await adminService.getApplications({
          page,
          limit: PAGE_SIZE,
          status: statusFilter === 'all' ? undefined : statusFilter,
          department: departmentFilter === 'all' ? undefined : departmentFilter,
          search: combinedSearch || undefined,
          sortBy: 'updatedAt',
          sortDir: 'desc',
        });
        if (!active) return;
        setRows(result.applications || []);
        setTotal(result.total || 0);
        const nextPages = Math.max(1, result.pages || 1);
        setPages(nextPages);
        if (page > nextPages) setPage(nextPages);
      } catch (error) {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setPages(1);
        setLoadError(getApiErrorMessage(error, 'Unable to load applications. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, combinedSearch, statusFilter, departmentFilter]);

  return (
    <section className="admin-page">
      <AdminPageHeading title="All applications" description="Search and review submitted applications from the shared BizFlow workspace." />
      <DemoNotice>These are the same submitted application records used by the Business Owner and Officer portals. Drafts are not included.</DemoNotice>
      <ErrorNotice>{applicationStorageError || loadError}</ErrorNotice>
      <section aria-label="Application filters" className="admin-panel">
        <div className="admin-toolbar">
          <label className="admin-filter-search">
            <Search aria-hidden="true" size={16} />
            <span className="sr-only">Search applications</span>
            <input aria-label="Search applications" onChange={(event) => setQuery(event.target.value)} placeholder="Search ID, business, approval or officer" value={query} />
          </label>
          <label className="admin-select-filter">
            <span>Status</span>
            <select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
              <option value="all">All statuses</option>
              {SUBMITTED_STATUS_OPTIONS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="admin-select-filter">
            <span>Department</span>
            <select onChange={(event) => setDepartmentFilter(event.target.value)} value={departmentFilter}>
              <option value="all">All departments</option>
              {departments.map((department) => <option key={department} value={department}>{department}</option>)}
            </select>
          </label>
          <span aria-live="polite" className="admin-result-count">
            {loading ? 'Loading…' : `${rows.length} of ${total} applications`}
          </span>
        </div>
        {loading ? (
          <div className="admin-empty-state" role="status">
            <h3>Loading applications…</h3>
            <p>Fetching live records from the BizFlow database.</p>
          </div>
        ) : rows.length ? (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Application</th>
                    <th scope="col">Business</th>
                    <th scope="col">Department</th>
                    <th scope="col">Assigned officer</th>
                    <th scope="col">Submitted</th>
                    <th scope="col">Status</th>
                    <th scope="col">Last updated</th>
                    <th scope="col"><span className="sr-only">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((application) => (
                    <tr key={application.id}>
                      <td><strong>{application.id}</strong><small>{application.approvalName || 'Approval not recorded'}</small></td>
                      <td>{application.businessName || 'Business not recorded'}</td>
                      <td>{application.department || 'Department not recorded'}</td>
                      <td>{getAssignedOfficer(application, adminData.users)}</td>
                      <td>{formatAppDate(application.submittedAt)}</td>
                      <td><span className={`admin-status admin-status--${application.status}`}>{getApplicationStatusLabel(application.status)}</span></td>
                      <td>{formatAdminDate(application.updatedAt || application.submittedAt, adminData.settings.timezone, false)}</td>
                      <td><Link aria-label={`View application ${application.id}`} className="admin-square-icon" to={`/admin/applications/${encodeURIComponent(application.id)}`}><ArrowRight aria-hidden="true" size={15} /></Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="admin-pagination">
                <button className="admin-button admin-button--secondary admin-button--small" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">Previous</button>
                <span>Page {page} of {pages}</span>
                <button className="admin-button admin-button--secondary admin-button--small" disabled={page >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} type="button">Next</button>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            title={total > 0 ? 'No matching applications' : 'No submitted applications'}
            description={total > 0
              ? 'Try a different search term or filter.'
              : 'Submitted records will appear here when Business Owners create applications.'}
          />
        )}
      </section>
    </section>
  );
}

export default AdminApplications;
