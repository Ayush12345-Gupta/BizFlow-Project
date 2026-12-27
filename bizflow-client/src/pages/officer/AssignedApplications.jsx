import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowDownUp, ArrowRight, Filter, RotateCcw, Search } from 'lucide-react';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_OPTIONS,
  formatAppDate,
  getApplicationStatusLabel,
} from '../../data/applicationsDemoData.js';
import { OFFICER_PRIORITY_OPTIONS } from '../../data/officerDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import {
  getApplicationPriority,
  getApplicationSla,
  getOfficerIdentity,
  getOfficerWorkload,
} from '../../services/officerReviewService.js';
import { listApplications } from '../../services/applicationService.js';
import { getApiErrorMessage } from '../../services/api.js';

const PAGE_SIZE = 8;
const SORT_OPTIONS = [
  { value: 'urgency', label: 'SLA urgency' },
  { value: 'submitted-desc', label: 'Submission date: newest' },
  { value: 'submitted-asc', label: 'Submission date: oldest' },
  { value: 'deadline-asc', label: 'SLA deadline: soonest' },
];
const ACTIVE_STATUS_OPTIONS = APPLICATION_STATUS_OPTIONS.filter(({ value }) => value !== APPLICATION_STATUSES.DRAFT);

function sortParams(sortBy) {
  if (sortBy === 'submitted-desc') return { sortBy: 'submittedAt', sortDir: 'desc' };
  if (sortBy === 'submitted-asc') return { sortBy: 'submittedAt', sortDir: 'asc' };
  if (sortBy === 'deadline-asc') return { sortBy: 'deadline-asc' };
  return { sortBy: 'urgency' };
}

function AssignedApplications() {
  const { applications, searchTerm = '' } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('urgency');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const workload = getOfficerWorkload(applications || [], officer.id);
  const departments = [...new Set(workload.map((application) => application.department).filter(Boolean))].sort();
  const normalizedSearch = searchTerm.trim();
  const hasFilters = statusFilter !== 'all'
    || departmentFilter !== 'all'
    || priorityFilter !== 'all'
    || dateFrom
    || dateTo
    || sortBy !== 'urgency'
    || normalizedSearch;

  useEffect(() => {
    setPage(1);
  }, [normalizedSearch]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setLoadError('');
      try {
        const sort = sortParams(sortBy);
        const result = await listApplications({
          page,
          limit: PAGE_SIZE,
          status: statusFilter === 'all' ? undefined : statusFilter,
          department: departmentFilter === 'all' ? undefined : departmentFilter,
          priority: priorityFilter === 'all' ? undefined : priorityFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          search: normalizedSearch || undefined,
          ...sort,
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
        setLoadError(getApiErrorMessage(error, 'Unable to load assigned applications. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, normalizedSearch, statusFilter, departmentFilter, priorityFilter, dateFrom, dateTo, sortBy]);

  function clearFilters() {
    setStatusFilter('all');
    setDepartmentFilter('all');
    setPriorityFilter('all');
    setDateFrom('');
    setDateTo('');
    setSortBy('urgency');
    setPage(1);
  }

  return (
    <section aria-labelledby="assigned-applications-title" className="officer-page">
      <div className="officer-page-intro">
        <div>
          <span className="officer-eyebrow">REVIEW WORKSPACE</span>
          <h2 id="assigned-applications-title">Assigned applications</h2>
          <p>Search, prioritize and review applications in your assigned queue.</p>
        </div>
        <span className="officer-demo-pill">OFFICER QUEUE</span>
      </div>

      <section aria-label="Application filters" className="officer-filter-panel">
        <div className="officer-filter-heading">
          <Filter aria-hidden="true" size={17} />
          <strong>Filter workload</strong>
          {hasFilters && <button className="officer-clear-filters" onClick={clearFilters} type="button"><RotateCcw size={14} /> Clear filters</button>}
        </div>
        <div className="officer-filter-grid">
          <label className="officer-filter-field">
            <span>Status</span>
            <select onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} value={statusFilter}>
              <option value="all">All statuses</option>
              {ACTIVE_STATUS_OPTIONS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="officer-filter-field">
            <span>Department</span>
            <select onChange={(event) => { setDepartmentFilter(event.target.value); setPage(1); }} value={departmentFilter}>
              <option value="all">All departments</option>
              {departments.map((department) => <option key={department} value={department}>{department}</option>)}
            </select>
          </label>
          <label className="officer-filter-field">
            <span>Priority</span>
            <select onChange={(event) => { setPriorityFilter(event.target.value); setPage(1); }} value={priorityFilter}>
              <option value="all">All priorities</option>
              {OFFICER_PRIORITY_OPTIONS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="officer-filter-field">
            <span>Submitted from</span>
            <input onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} type="date" value={dateFrom} />
          </label>
          <label className="officer-filter-field">
            <span>Submitted to</span>
            <input onChange={(event) => { setDateTo(event.target.value); setPage(1); }} type="date" value={dateTo} />
          </label>
          <label className="officer-filter-field">
            <span><ArrowDownUp aria-hidden="true" size={14} /> Sort by</span>
            <select onChange={(event) => { setSortBy(event.target.value); setPage(1); }} value={sortBy}>
              {SORT_OPTIONS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section aria-label="Assigned application records" className="officer-table-panel">
        <div className="officer-table-heading">
          <div>
            <h3>Application queue</h3>
            <p>{loading ? 'Loading applications…' : `${total} ${total === 1 ? 'application' : 'applications'} match your filters`}</p>
          </div>
          <span className="officer-sla-note">SLA target: 5 calendar days</span>
        </div>
        {loadError && <p className="officer-field-error" role="alert">{loadError}</p>}
        {loading ? (
          <div aria-live="polite" className="officer-loading" role="status">Loading assigned applications…</div>
        ) : rows.length === 0 ? (
          <div className="officer-empty-state">
            <Search aria-hidden="true" size={23} />
            <strong>{workload.length || total ? 'No matching applications' : 'No applications assigned yet'}</strong>
            <span>{workload.length || total ? 'Adjust the search or filters to see more records.' : 'Submitted applications will appear here when available.'}</span>
            {hasFilters && <button className="officer-secondary-button" onClick={clearFilters} type="button">Clear filters</button>}
          </div>
        ) : (
          <>
            <div className="officer-table-scroll">
              <table className="officer-table">
                <thead>
                  <tr>
                    <th scope="col">Application ID</th>
                    <th scope="col">Business name</th>
                    <th scope="col">Approval type</th>
                    <th scope="col">Department</th>
                    <th scope="col">Submitted</th>
                    <th scope="col">Priority</th>
                    <th scope="col">SLA status</th>
                    <th scope="col">Current status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((application) => {
                    const sla = getApplicationSla(application);
                    const priority = getApplicationPriority(application);
                    return (
                      <tr key={application.id}>
                        <td className="officer-application-id">{application.id}</td>
                        <td className="officer-business-cell">{application.businessName || 'Business not recorded'}</td>
                        <td>{application.approvalName || 'Approval not recorded'}</td>
                        <td>{application.department || 'Department not recorded'}</td>
                        <td>{formatAppDate(application.submittedAt)}</td>
                        <td><span className={`officer-priority-badge officer-priority-badge--${priority}`}>{priority}</span></td>
                        <td>
                          <span className={`officer-sla officer-sla--${sla.state}`}>{sla.label}</span>
                          {sla.deadlineAt && <small className="officer-deadline-date">Due {formatAppDate(sla.deadlineAt.toISOString())}</small>}
                        </td>
                        <td><span className={`officer-status-badge officer-status-badge--${application.status}`}>{getApplicationStatusLabel(application.status)}</span></td>
                        <td>
                          <Link
                            aria-label={`Review ${application.id}`}
                            className="officer-review-link"
                            to={`/officer/applications/${encodeURIComponent(application.id)}/review`}
                          >
                            Review <ArrowRight aria-hidden="true" size={14} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="officer-pagination">
              <span>Page {page} of {pages}</span>
              <div>
                <button className="officer-secondary-button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">Previous</button>
                <button className="officer-secondary-button" disabled={page >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} type="button">Next</button>
              </div>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

export default AssignedApplications;
