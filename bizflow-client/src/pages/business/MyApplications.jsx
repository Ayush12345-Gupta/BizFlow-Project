import { useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CircleCheck,
  CircleX,
  Clock3,
  FileEdit,
  Files,
  Info,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import Modal from '../../components/common/Modal.jsx';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_OPTIONS,
  formatAppDate,
  getApplicationStatusLabel,
} from '../../data/applicationsDemoData.js';
import { deleteApplication, getApplicationSummary, listApplications } from '../../services/applicationService.js';
import { getApiErrorMessage } from '../../services/api.js';

const PAGE_SIZE = 10;
const SORT_OPTIONS = [
  { value: 'submitted-desc', label: 'Submission date: newest first' },
  { value: 'submitted-asc', label: 'Submission date: oldest first' },
  { value: 'updated-desc', label: 'Last updated: newest first' },
  { value: 'updated-asc', label: 'Last updated: oldest first' },
];

const SUMMARY_CARDS = [
  { label: 'Total Applications', icon: Files, tone: 'total', status: '' },
  { label: 'Submitted', icon: Send, tone: 'submitted', status: APPLICATION_STATUSES.SUBMITTED },
  { label: 'Under Review', icon: Clock3, tone: 'review', status: APPLICATION_STATUSES.UNDER_REVIEW },
  { label: 'Approved', icon: CircleCheck, tone: 'approved', status: APPLICATION_STATUSES.APPROVED },
  { label: 'Rejected', icon: CircleX, tone: 'rejected', status: APPLICATION_STATUSES.REJECTED },
  { label: 'Drafts', icon: FileEdit, tone: 'draft', status: APPLICATION_STATUSES.DRAFT },
];

function sortParams(sortBy) {
  return {
    sortBy: sortBy.startsWith('updated') ? 'updatedAt' : 'submittedAt',
    sortDir: sortBy.endsWith('asc') ? 'asc' : 'desc',
  };
}

function MyApplications() {
  const {
    searchTerm = '',
    setApplications,
    applicationStorageError = '',
  } = useOutletContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const [draftToDelete, setDraftToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [summary, setSummary] = useState({ total: 0, byStatus: {} });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const requestedStatus = searchParams.get('status') || 'all';
  const statusFilter = requestedStatus === 'all'
    || APPLICATION_STATUS_OPTIONS.some((status) => status.value === requestedStatus)
    ? requestedStatus
    : 'all';
  const requestedSort = searchParams.get('sort') || SORT_OPTIONS[0].value;
  const sortBy = SORT_OPTIONS.some((option) => option.value === requestedSort)
    ? requestedSort
    : SORT_OPTIONS[0].value;
  const normalizedSearch = searchTerm.trim();
  const listQuery = searchParams.toString();
  const detailsQuery = listQuery ? `?${listQuery}` : '';

  useEffect(() => {
    setPage(1);
  }, [normalizedSearch, statusFilter, sortBy]);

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
          search: normalizedSearch || undefined,
          sortBy: sort.sortBy,
          sortDir: sort.sortDir,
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
        setLoadError(getApiErrorMessage(error, 'Unable to load your applications. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, normalizedSearch, statusFilter, sortBy, refreshTick]);

  useEffect(() => {
    let active = true;
    getApplicationSummary()
      .then((data) => {
        if (!active) return;
        setSummary({ total: data.total || 0, byStatus: data.byStatus || {} });
      })
      .catch(() => {
        if (active) setSummary({ total: 0, byStatus: {} });
      });
    return () => { active = false; };
  }, [refreshTick]);

  function updateListParameter(name, value) {
    const nextParams = new URLSearchParams(searchParams);
    if (!value || value === 'all' || value === SORT_OPTIONS[0].value) nextParams.delete(name);
    else nextParams.set(name, value);
    setSearchParams(nextParams, { replace: true });
  }

  async function deleteDraft() {
    if (!draftToDelete) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteApplication(draftToDelete.applicationId || draftToDelete.id);
      setApplications((current) => current.filter((application) => application.id !== draftToDelete.id));
      setDraftToDelete(null);
      if (rows.length === 1 && page > 1) setPage((current) => Math.max(1, current - 1));
      else setRefreshTick((current) => current + 1);
    } catch (error) {
      setDeleteError(getApiErrorMessage(error, 'Unable to delete the draft.'));
    } finally {
      setDeleting(false);
    }
  }

  const summaryCount = (status) => (
    status ? Number(summary.byStatus[status] || 0) : Number(summary.total || 0)
  );

  return (
    <section aria-labelledby="applications-title" className="apps-page">
      <div className="apps-intro">
        <div>
          <span className="approval-discovery-eyebrow">APPLICATION TRACKING</span>
          <h2 id="applications-title">My applications</h2>
          <p>Track your applications and continue drafts saved in this workspace.</p>
        </div>
        <Link className="business-primary-button" to="/business/applications/new">
          <Plus aria-hidden="true" size={15} /> New application
        </Link>
      </div>

      {(applicationStorageError || loadError) && (
        <p className="application-storage-warning" role="alert">{loadError || applicationStorageError}</p>
      )}

      <section aria-label="Application summary" className="apps-summary-grid">
        {SUMMARY_CARDS.map(({ icon: Icon, label, status, tone }) => (
          <article className={`apps-summary-card apps-summary-card--${tone}`} key={label}>
            <span aria-hidden="true" className="apps-summary-icon"><Icon size={17} /></span>
            <div>
              <span>{label}</span>
              <strong>{summaryCount(status)}</strong>
            </div>
          </article>
        ))}
      </section>

      <div className="apps-toolbar">
        <label className="apps-select-field">
          <span>Status</span>
          <select
            aria-label="Filter applications by status"
            onChange={(event) => updateListParameter('status', event.target.value)}
            value={statusFilter}
          >
            <option value="all">All statuses</option>
            {APPLICATION_STATUS_OPTIONS.map((status) => (
              <option key={status.value} value={status.value}>{status.label}</option>
            ))}
          </select>
        </label>
        <label className="apps-select-field apps-sort-field">
          <span>Sort by</span>
          <select
            aria-label="Sort applications"
            onChange={(event) => updateListParameter('sort', event.target.value)}
            value={sortBy}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <span aria-live="polite" className="apps-count">
          {loading ? 'Loading…' : `${rows.length} of ${total} ${total === 1 ? 'record' : 'records'}`}
        </span>
      </div>

      {loading ? (
        <div aria-live="polite" className="apps-loading" role="status">
          <span className="apps-loading-spinner" />
          Loading saved applications…
        </div>
      ) : rows.length === 0 ? (
        <div className="apps-empty">
          <span aria-hidden="true" className="new-app-empty-icon"><Search size={22} /></span>
          <h3>{summary.total === 0 ? 'No applications yet' : 'No matching applications'}</h3>
          <p>
            {summary.total === 0
              ? 'Start an application to see it tracked here.'
              : 'Try a different search term or status filter.'}
          </p>
          {summary.total === 0 && (
            <Link className="business-primary-button" to="/business/applications/new">
              Start an application <ArrowRight aria-hidden="true" size={15} />
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="apps-table-wrap">
            <table className="apps-table">
              <thead>
                <tr>
                  <th scope="col">Application ID</th>
                  <th scope="col">Business Name</th>
                  <th scope="col">Approval Name</th>
                  <th scope="col">Submission Date</th>
                  <th scope="col">Last Updated</th>
                  <th scope="col">Application Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((application) => {
                  const isDraft = application.status === APPLICATION_STATUSES.DRAFT;
                  const draftQuery = `?draft=${encodeURIComponent(application.id)}`;

                  return (
                    <tr key={application.id}>
                      <td className="apps-table-ref">{application.id}</td>
                      <td className="apps-table-business">{application.businessName || 'Business not recorded'}</td>
                      <td>{application.approvalName || 'Approval not recorded'}</td>
                      <td>{isDraft ? '—' : formatAppDate(application.submittedAt)}</td>
                      <td>{formatAppDate(application.updatedAt)}</td>
                      <td>
                        <div className="apps-status-cell">
                          <span className={`apps-status apps-status--${application.status}`}>
                            {getApplicationStatusLabel(application.status)}
                          </span>
                          {application.officerRemarks?.at(-1)?.text && (
                            <small className="apps-status-remark">
                              Latest officer remark: {application.officerRemarks.at(-1).text}
                            </small>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="apps-table-actions">
                          <Link
                            className="apps-open-btn"
                            to={`/business/applications/${encodeURIComponent(application.id)}${detailsQuery}`}
                          >
                            View details <ArrowRight aria-hidden="true" size={13} />
                          </Link>
                          {isDraft && (
                            <>
                              <Link
                                className="apps-continue-btn"
                                to={`/business/applications/new${draftQuery}`}
                              >
                                Continue
                              </Link>
                              <button
                                aria-label={`Delete draft ${application.id}`}
                                className="apps-delete-btn"
                                onClick={() => setDraftToDelete(application)}
                                type="button"
                              >
                                <Trash2 aria-hidden="true" size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="apps-pagination">
              <span>Page {page} of {pages}</span>
              <div>
                <button className="business-secondary-button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">Previous</button>
                <button className="business-secondary-button" disabled={page >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} type="button">Next</button>
              </div>
            </div>
          )}
        </>
      )}

      <p className="new-app-hint apps-demo-note">
        <Info aria-hidden="true" size={13} />
        Applications are tracked in BizFlow only. No applications are submitted to government departments.
      </p>

      <Modal
        className="business-modal apps-delete-modal"
        isOpen={Boolean(draftToDelete)}
        onClose={() => setDraftToDelete(null)}
        title="Delete saved draft?"
      >
        {draftToDelete && (
          <div className="business-delete-dialog">
            <span aria-hidden="true" className="business-delete-icon"><Trash2 size={20} /></span>
            <p>
              Delete the draft <strong>{draftToDelete.id}</strong> for{' '}
              <strong>{draftToDelete.approvalName}</strong>? This permanently removes the draft and its uploaded documents.
            </p>
            {deleteError && <p className="field-error" role="alert">{deleteError}</p>}
            <div className="business-delete-actions">
              <button className="business-secondary-button" onClick={() => { setDeleteError(''); setDraftToDelete(null); }} disabled={deleting} type="button">
                Cancel
              </button>
              <button className="business-danger-button" onClick={deleteDraft} disabled={deleting} type="button">
                {deleting ? 'Deleting…' : 'Delete draft'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default MyApplications;
