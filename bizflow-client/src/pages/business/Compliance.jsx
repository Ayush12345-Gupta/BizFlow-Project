import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileCheck2,
  Info,
  RotateCw,
  Search,
} from 'lucide-react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import Modal from '../../components/common/Modal.jsx';
import {
  COMPLIANCE_STATUSES,
  COMPLIANCE_STATUS_OPTIONS,
} from '../../data/complianceDemoData.js';
import {
  getComplianceDaysRemaining,
  getComplianceRecord,
  getComplianceRenewalHistory,
  getComplianceStatus,
} from '../../services/complianceService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { formatDate } from '../../utils/helpers.js';

const SUMMARY_CARDS = [
  { label: 'Total Compliance Records', icon: FileCheck2, tone: 'total' },
  { label: 'Active Approvals', icon: CheckCircle2, tone: 'active', status: COMPLIANCE_STATUSES.ACTIVE },
  { label: 'Expiring Soon', icon: Clock3, tone: 'soon', status: COMPLIANCE_STATUSES.EXPIRING_SOON },
  { label: 'Expired', icon: AlertTriangle, tone: 'expired', status: COMPLIANCE_STATUSES.EXPIRED },
  { label: 'Renewal Pending', icon: RotateCw, tone: 'pending', status: COMPLIANCE_STATUSES.RENEWAL_PENDING },
];

const STATUS_LABELS = {
  [COMPLIANCE_STATUSES.ACTIVE]: 'Active',
  [COMPLIANCE_STATUSES.EXPIRING_SOON]: 'Expiring soon',
  [COMPLIANCE_STATUSES.EXPIRED]: 'Expired',
  [COMPLIANCE_STATUSES.RENEWAL_PENDING]: 'Renewal pending',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatRemainingDays(days) {
  if (days === 0) return 'Due today';
  if (days < 0) return `${Math.abs(days)} days overdue`;
  return `${days} days remaining`;
}

function enrichComplianceRecord(record, businesses = [], applications = []) {
  const business = businesses.find((item) => item.id === record.businessId);
  const daysRemaining = getComplianceDaysRemaining(record.expiryDate);
  return {
    ...record,
    businessName: record.businessName || business?.businessName || 'Business not found',
    status: getComplianceStatus(record, applications),
    daysRemaining,
  };
}

function Compliance() {
  const {
    applications = [],
    businesses = [],
    complianceRecords = [],
    approvals: approvalCatalogue = [],
  } = useOutletContext();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [businessFilter, setBusinessFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [selectedRecordId, setSelectedRecordId] = useState('');
  const [detailRecord, setDetailRecord] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [renewalError, setRenewalError] = useState('');

  const records = useMemo(
    () => complianceRecords.map((record) => enrichComplianceRecord(record, businesses, applications)),
    [applications, businesses, complianceRecords],
  );

  const counts = useMemo(() => records.reduce((result, record) => {
    if (record.status) result[record.status] = (result[record.status] || 0) + 1;
    return result;
  }, {}), [records]);

  const filteredRecords = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return records.filter((record) => {
      const matchesSearch = !normalizedQuery || [
        record.approvalName,
        record.businessName,
        record.department,
      ].some((value) => (value || '').toLowerCase().includes(normalizedQuery));
      const matchesBusiness = businessFilter === 'all' || record.businessId === businessFilter;
      const matchesStatus = statusFilter === 'all' || record.status === statusFilter;
      return matchesSearch && matchesBusiness && matchesStatus;
    });
  }, [businessFilter, query, records, statusFilter]);

  const upcomingReminders = records
    .filter((record) => record.daysRemaining !== null && record.daysRemaining >= 0 && record.daysRemaining <= 90)
    .sort((left, right) => left.daysRemaining - right.daysRemaining);
  const selectedRecord = useMemo(
    () => (detailRecord ? enrichComplianceRecord(detailRecord, businesses, applications) : null),
    [applications, businesses, detailRecord],
  );
  const calendarStart = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth(),
    1 - new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1).getDay(),
  );
  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(calendarStart.getFullYear(), calendarStart.getMonth(), calendarStart.getDate() + index);
    return {
      date,
      key: getDateKey(date),
      inMonth: date.getMonth() === calendarMonth.getMonth(),
      records: records.filter((record) => record.expiryDate === getDateKey(date)),
    };
  });
  const todayKey = getDateKey(new Date());

  function startRenewal(record) {
    setRenewalError('');
    const businessExists = businesses.some((business) => business.id === record.businessId);
    const hasApprovalLink = Boolean(record.approvalId);

    if (!businessExists || !hasApprovalLink) {
      setRenewalError('This record is missing a linked business or approval, so a renewal cannot be started.');
      return;
    }
    if (record.status === COMPLIANCE_STATUSES.RENEWAL_PENDING) {
      setRenewalError('A renewal application is already in progress for this record.');
      return;
    }
    if (record.status === COMPLIANCE_STATUSES.EXPIRED) {
      setRenewalError('This compliance record has expired and cannot be renewed.');
      return;
    }

    const params = new URLSearchParams({
      business: record.businessId,
      approval: record.approvalId,
      purpose: 'renewal',
      compliance: record.id,
    });
    navigate(`/business/applications/new?${params.toString()}`);
  }

  function moveCalendarMonth(amount) {
    setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + amount, 1));
  }

  async function openRecordDetails(recordId) {
    setSelectedRecordId(recordId);
    setDetailRecord(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const record = await getComplianceRecord(recordId);
      setDetailRecord(record);
    } catch (error) {
      setDetailError(getApiErrorMessage(error, 'Unable to load compliance record details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    setSelectedRecordId('');
    setDetailRecord(null);
    setDetailError('');
    setDetailLoading(false);
  }

  return (
    <section aria-labelledby="compliance-title" className="compliance-page">
      <header className="compliance-intro">
        <div>
          <span className="approval-discovery-eyebrow">COMPLIANCE CENTER</span>
          <h2 id="compliance-title">Compliance &amp; renewals</h2>
          <p>Track approvals, approaching expiry dates, and renewal activity in one place.</p>
        </div>
        <span className="compliance-demo-chip"><ShieldCheckIcon /> COMPLIANCE TRACKER</span>
      </header>

      <div className="compliance-demo-note" role="note">
        <Info aria-hidden="true" size={16} />
        <p><strong>Compliance tracking:</strong> Records, reminders and renewal statuses track approvals within BizFlow. They are not official government licences or decisions.</p>
      </div>

      {renewalError && (
        <p className="compliance-error" role="alert">
          <AlertTriangle aria-hidden="true" size={15} /> {renewalError}
        </p>
      )}

      <section aria-label="Compliance summary" className="compliance-summary-grid">
        {SUMMARY_CARDS.map(({ icon: Icon, label, status, tone }) => (
          <article className={`compliance-summary-card compliance-summary-card--${tone}`} key={label}>
            <span aria-hidden="true" className="compliance-summary-icon"><Icon size={17} /></span>
            <div>
              <span>{label}</span>
              <strong>{status ? counts[status] || 0 : records.length}</strong>
            </div>
          </article>
        ))}
      </section>

      <section aria-labelledby="compliance-records-title" className="compliance-panel">
        <div className="compliance-panel-heading">
          <div>
            <h3 id="compliance-records-title">Compliance records</h3>
            <p>Status is calculated from expiry dates and linked renewal applications.</p>
          </div>
          <span className="compliance-record-count">{filteredRecords.length} {filteredRecords.length === 1 ? 'record' : 'records'}</span>
        </div>

        <div className="compliance-filters">
          <label className="compliance-search">
            <Search aria-hidden="true" size={16} />
            <input
              aria-label="Search compliance records"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search approval, business or department"
              type="search"
              value={query}
            />
          </label>
          <label className="compliance-filter">
            <span>Business</span>
            <select aria-label="Filter compliance by business" onChange={(event) => setBusinessFilter(event.target.value)} value={businessFilter}>
              <option value="all">All businesses</option>
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>{business.businessName}</option>
              ))}
            </select>
          </label>
          <label className="compliance-filter">
            <span>Status</span>
            <select aria-label="Filter compliance by status" onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
              <option value="all">All statuses</option>
              {COMPLIANCE_STATUS_OPTIONS.map((status) => (
                <option key={status.value} value={status.value}>{status.label}</option>
              ))}
            </select>
          </label>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="compliance-empty">
            <span aria-hidden="true"><Search size={20} /></span>
            <h4>{records.length === 0 ? 'No compliance records yet' : 'No matching records'}</h4>
            <p>{records.length === 0 ? 'Approved records will appear here when available.' : 'Try a different search term or filter.'}</p>
          </div>
        ) : (
          <div className="compliance-table-wrap">
            <table className="compliance-table">
              <thead>
                <tr>
                  <th scope="col">Approval / License Name</th>
                  <th scope="col">Business Name</th>
                  <th scope="col">Issuing Department</th>
                  <th scope="col">Issue Date</th>
                  <th scope="col">Expiry Date</th>
                  <th scope="col">Compliance Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((record) => (
                  <tr key={record.id}>
                    <td className="compliance-approval-name">
                      <strong>{record.approvalName}</strong>
                      {record.isDemo && <small>Demo record</small>}
                    </td>
                    <td>{record.businessName}</td>
                    <td>{record.department}</td>
                    <td>{formatDate(record.issueDate)}</td>
                    <td>
                      <strong>{formatDate(record.expiryDate)}</strong>
                      {record.daysRemaining !== null && (
                        <small className="compliance-days">{formatRemainingDays(record.daysRemaining)}</small>
                      )}
                    </td>
                    <td>
                      <span className={`compliance-status compliance-status--${record.status || 'unknown'}`}>
                        {STATUS_LABELS[record.status] || 'Date unavailable'}
                      </span>
                    </td>
                    <td>
                      <div className="compliance-actions">
                        <button className="compliance-view-button" onClick={() => openRecordDetails(record.id)} type="button">
                          View details
                        </button>
                        <button
                          className="compliance-renew-button"
                          disabled={[COMPLIANCE_STATUSES.RENEWAL_PENDING, COMPLIANCE_STATUSES.EXPIRED].includes(record.status)}
                          onClick={() => startRenewal(record)}
                          title={record.status === COMPLIANCE_STATUSES.EXPIRED ? 'Expired compliance records cannot be renewed.' : undefined}
                          type="button"
                        >
                          <RotateCw aria-hidden="true" size={13} />
                          {record.status === COMPLIANCE_STATUSES.RENEWAL_PENDING ? 'Renewal pending' : 'Renew now'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="compliance-lower-grid">
        <section aria-labelledby="compliance-calendar-title" className="compliance-panel compliance-calendar-panel">
          <div className="compliance-panel-heading">
            <div>
              <h3 id="compliance-calendar-title">Expiry calendar</h3>
              <p>Upcoming expiry dates and approaching deadlines.</p>
            </div>
            <div className="compliance-calendar-controls">
              <button aria-label="Previous month" onClick={() => moveCalendarMonth(-1)} type="button"><ChevronLeft size={16} /></button>
              <strong>{new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(calendarMonth)}</strong>
              <button aria-label="Next month" onClick={() => moveCalendarMonth(1)} type="button"><ChevronRight size={16} /></button>
            </div>
          </div>

          <div className="compliance-calendar-grid" role="grid" aria-label="Monthly expiry calendar">
            {WEEKDAYS.map((day) => <span className="compliance-weekday" key={day} role="columnheader">{day}</span>)}
            {calendarDays.map(({ date, inMonth, key, records: dayRecords }) => (
              <div
                aria-label={`${date.toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' })}${dayRecords.length ? `, ${dayRecords.length} expiry` : ''}`}
                className={`compliance-calendar-day${inMonth ? '' : ' is-outside'}${key === todayKey ? ' is-today' : ''}`}
                key={key}
                role="gridcell"
              >
                <span className="compliance-day-number">{date.getDate()}</span>
                {dayRecords.map((record) => (
                  <button
                    className={`compliance-calendar-event compliance-calendar-event--${record.status || 'unknown'}`}
                    key={record.id}
                    onClick={() => openRecordDetails(record.id)}
                    title={`${record.approvalName} — ${record.businessName}`}
                    type="button"
                  >
                    {record.approvalName}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="compliance-calendar-legend" aria-label="Calendar status legend">
            {COMPLIANCE_STATUS_OPTIONS.map((status) => (
              <span key={status.value}><i className={`compliance-legend-dot compliance-legend-dot--${status.value}`} />{status.label}</span>
            ))}
          </div>
        </section>

        <section aria-labelledby="compliance-reminders-title" className="compliance-panel compliance-reminders-panel">
          <div className="compliance-panel-heading">
            <div>
              <h3 id="compliance-reminders-title">Upcoming renewal reminders</h3>
              <p>Records expiring within 90 days.</p>
            </div>
            <CalendarDays aria-hidden="true" className="compliance-heading-icon" size={18} />
          </div>
          {upcomingReminders.length === 0 ? (
            <div className="compliance-reminder-empty">No upcoming expiry dates within 90 days.</div>
          ) : (
            <ul className="compliance-reminder-list">
              {upcomingReminders.map((record) => (
                <li key={record.id}>
                  <span className={`compliance-reminder-icon compliance-reminder-icon--${record.status || 'unknown'}`}>
                    <Clock3 aria-hidden="true" size={15} />
                  </span>
                  <div>
                    <strong>{record.approvalName}</strong>
                    <span>{record.businessName} · {formatDate(record.expiryDate)}</span>
                  </div>
                  <small>{formatRemainingDays(record.daysRemaining)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <p className="compliance-footnote"><Info aria-hidden="true" size={13} /> Compliance dates and renewal history track approvals within BizFlow. Verify official requirements with the relevant authority.</p>

      <Modal
        className="business-modal compliance-details-modal"
        isOpen={Boolean(selectedRecordId)}
        onClose={closeDetails}
        title="Compliance record details"
      >
        {detailLoading && (
          <div className="compliance-empty" role="status">
            <span aria-hidden="true"><RotateCw size={20} /></span>
            <h4>Loading record…</h4>
            <p>Fetching the latest compliance data from MongoDB.</p>
          </div>
        )}
        {!detailLoading && detailError && (
          <p className="compliance-error" role="alert">
            <AlertTriangle aria-hidden="true" size={15} /> {detailError}
          </p>
        )}
        {!detailLoading && selectedRecord && (
          <div className="compliance-details">
            <div className="compliance-details-heading">
              <span className={`compliance-status compliance-status--${selectedRecord.status || 'unknown'}`}>
                {STATUS_LABELS[selectedRecord.status] || 'Date unavailable'}
              </span>
              <h3>{selectedRecord.approvalName}</h3>
              <p>{selectedRecord.businessName} · {selectedRecord.department}</p>
            </div>
            <dl className="compliance-detail-grid">
              <div><dt>Issue date</dt><dd>{formatDate(selectedRecord.issueDate)}</dd></div>
              <div><dt>Expiry date</dt><dd>{formatDate(selectedRecord.expiryDate)}</dd></div>
              <div><dt>Business</dt><dd>{selectedRecord.businessName}</dd></div>
              <div><dt>Record reference</dt><dd>{selectedRecord.id}</dd></div>
            </dl>
            <div className="compliance-history">
              <h4>Renewal history</h4>
              {getComplianceRenewalHistory(selectedRecord, applications).length === 0 ? (
                <p>No renewal activity is recorded for this record.</p>
              ) : (
                <ol>
                  {getComplianceRenewalHistory(selectedRecord, applications).map((entry) => (
                    <li key={entry.id}>
                      <span aria-hidden="true"><CheckCircle2 size={14} /></span>
                      <div>
                        <strong>{entry.title}</strong>
                        <small>{formatDate(entry.date)}</small>
                        <p>{entry.note}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <p className="compliance-detail-demo-note"><AlertTriangle aria-hidden="true" size={14} /> Records reflect BizFlow approval tracking only, not official government verification.</p>
            {renewalError && (
              <p className="compliance-error" role="alert">
                <AlertTriangle aria-hidden="true" size={15} /> {renewalError}
              </p>
            )}
            <div className="compliance-details-actions">
              <button className="business-secondary-button" onClick={closeDetails} type="button">Close</button>
              <button
                className="business-primary-button"
                disabled={[COMPLIANCE_STATUSES.RENEWAL_PENDING, COMPLIANCE_STATUSES.EXPIRED].includes(selectedRecord.status)}
                onClick={() => startRenewal(selectedRecord)}
                title={selectedRecord.status === COMPLIANCE_STATUSES.EXPIRED ? 'Expired compliance records cannot be renewed.' : undefined}
                type="button"
              >
                Renew now <ArrowUpRight aria-hidden="true" size={14} />
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

function ShieldCheckIcon() {
  return <Building2 aria-hidden="true" size={14} />;
}

export default Compliance;
