import { useCallback, useEffect, useState } from 'react';
import { Activity, Search } from 'lucide-react';
import adminService, { formatAdminDate } from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

function AuditLogs() {
  const { adminData, searchTerm = '' } = useAdminWorkspace();
  const timezone = adminData.settings.timezone;
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [appliedRange, setAppliedRange] = useState({ dateFrom: '', dateTo: '' });
  const [events, setEvents] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const search = `${query} ${searchTerm}`.trim();
      const data = await adminService.getAuditLogs({
        source: sourceFilter === 'all' ? undefined : sourceFilter,
        search: search || undefined,
        dateFrom: appliedRange.dateFrom || undefined,
        dateTo: appliedRange.dateTo || undefined,
        page,
        limit: 50,
      });
      setEvents(data.logs || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (loadError) {
      setEvents([]);
      setTotal(0);
      setPages(1);
      setError(getApiErrorMessage(loadError, 'Unable to load audit logs. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [appliedRange, page, query, searchTerm, sourceFilter]);

  useEffect(() => {
    const timer = setTimeout(loadLogs, 200);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm]);

  function applyDateRange(event) {
    event.preventDefault();
    setPage(1);
    setAppliedRange({ dateFrom, dateTo });
  }

  function clearDateRange() {
    setDateFrom('');
    setDateTo('');
    setPage(1);
    setAppliedRange({ dateFrom: '', dateTo: '' });
  }

  const hasDateFilter = Boolean(appliedRange.dateFrom || appliedRange.dateTo);

  return (
    <section className="admin-page">
      <AdminPageHeading title="Audit logs" description="Review recorded changes and application activity across all portals." />
      <DemoNotice>Audit entries are written to MongoDB whenever an important action occurs. Officers and business owners cannot view this audit trail.</DemoNotice>
      <section className="admin-panel">
        <div className="admin-toolbar">
          <label className="admin-filter-search"><Search size={16} /><input aria-label="Search audit logs" onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search actor, action or details" value={query} /></label>
          <label className="admin-select-filter"><span>Activity</span><select onChange={(event) => { setSourceFilter(event.target.value); setPage(1); }} value={sourceFilter}><option value="all">All activity</option><option value="Admin">Admin changes</option><option value="Officer">Officer activity</option><option value="Business">Business activity</option></select></label>
          <span className="admin-result-count">{total} events</span>
        </div>
        <form className="admin-date-filter" onSubmit={applyDateRange}>
          <label>From<input aria-label="Audit start date" onChange={(event) => setDateFrom(event.target.value)} type="date" value={dateFrom} /></label>
          <label>To<input aria-label="Audit end date" onChange={(event) => setDateTo(event.target.value)} type="date" value={dateTo} /></label>
          <button className="admin-button admin-button--primary admin-button--small" type="submit">Apply dates</button>
          {hasDateFilter && <button className="admin-button admin-button--secondary admin-button--small" onClick={clearDateRange} type="button">Clear dates</button>}
        </form>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        {loading ? (
          <div className="admin-empty-state" role="status"><h3>Loading audit logs…</h3><p>Fetching recorded activity from MongoDB.</p></div>
        ) : events.length ? (
          <>
            <ol className="admin-audit-list">{events.map((event) => <li key={event.id}><span className={`admin-audit-icon admin-audit-icon--${String(event.source).toLowerCase()}`}><Activity size={16} /></span><div className="admin-audit-copy"><div><strong>{event.action}</strong><span className={`admin-source-pill admin-source-pill--${String(event.source).toLowerCase()}`}>{event.source}</span></div><p>{event.detail}</p><small>{event.actor} · {formatAdminDate(event.at, timezone)}</small></div></li>)}</ol>
            {pages > 1 && (
              <div className="admin-pagination">
                <button className="admin-button admin-button--secondary admin-button--small" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">Previous</button>
                <span>Page {page} of {pages}</span>
                <button className="admin-button admin-button--secondary admin-button--small" disabled={page >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} type="button">Next</button>
              </div>
            )}
          </>
        ) : <EmptyState title="No audit events found" description="Activity will appear after admin changes or application updates are recorded." />}
      </section>
    </section>
  );
}

export default AuditLogs;
