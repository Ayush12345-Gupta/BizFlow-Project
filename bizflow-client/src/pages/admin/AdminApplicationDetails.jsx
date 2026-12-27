import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Building2, CalendarDays, Clock3, Download, Eye, FileText, ShieldAlert, UserRound } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import Modal from '../../components/common/Modal.jsx';
import { getApplicationStatusLabel } from '../../data/applicationsDemoData.js';
import { getBusiness } from '../../services/businessService.js';
import adminService, { assignApplication, formatAdminDate } from '../../services/adminService.js';
import { downloadDocumentFile, fetchDocumentBlobUrl } from '../../services/documentService.js';
import { getApiErrorMessage } from '../../services/api.js';
import {
  getCompatibleAssignmentOfficers,
  isAssignableApplication,
  isFinalizedApplication,
} from '../../utils/applicationAssignment.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

function DetailField({ label, value }) {
  return <div><dt>{label}</dt><dd>{value || '—'}</dd></div>;
}

function AdminApplicationDetails() {
  const { applicationId } = useParams();
  const { adminData } = useAdminWorkspace();
  const timezone = adminData.settings.timezone;
  const [application, setApplication] = useState(null);
  const [business, setBusiness] = useState(null);
  const [officers, setOfficers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedOfficer, setSelectedOfficer] = useState('');
  const [assignError, setAssignError] = useState('');
  const [assignNotice, setAssignNotice] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [docActionError, setDocActionError] = useState('');
  const [previewTarget, setPreviewTarget] = useState(null);
  const loadedApplicationIdRef = useRef(null);
  const previewUrlRef = useRef('');

  useEffect(() => () => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
  }, []);

  const loadApplication = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setDocActionError('');
    setAssignError('');
    setAssignNotice('');
    try {
      const detail = await adminService.getApplication(applicationId);
      setApplication(detail);
      const [officerList, departmentList, businessDetail] = await Promise.all([
        adminService.getUsers({ role: 'officer', status: 'active' }),
        adminService.getDepartments().catch(() => []),
        detail.businessId ? getBusiness(detail.businessId).catch(() => null) : Promise.resolve(null),
      ]);
      const compatibleOfficers = getCompatibleAssignmentOfficers(detail, officerList, departmentList);
      setOfficers(compatibleOfficers);
      setBusiness(businessDetail);
      setSelectedOfficer(
        detail.assignedOfficerId && compatibleOfficers.some((person) => person.id === detail.assignedOfficerId)
          ? detail.assignedOfficerId
          : '',
      );
    } catch (error) {
      setApplication(null);
      setBusiness(null);
      setOfficers([]);
      setSelectedOfficer('');
      setLoadError(getApiErrorMessage(error, 'Unable to load the application record.'));
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    if (loadedApplicationIdRef.current === applicationId) return;
    loadedApplicationIdRef.current = applicationId;
    loadApplication();
  }, [applicationId, loadApplication]);

  if (loading) {
    return (
      <section className="admin-page">
        <AdminPageHeading title="Application details" description="Loading the shared application record from MongoDB." />
        <div className="admin-empty-state" role="status">
          <h3>Loading application…</h3>
          <p>Fetching application, business and officer details.</p>
        </div>
      </section>
    );
  }

  if (!application) {
    return (
      <section className="admin-page">
        <AdminPageHeading title="Application not found" description="This submitted application is not available in the shared records." />
        {loadError && <ErrorNotice>{loadError}</ErrorNotice>}
        <EmptyState
          title="No submitted record found"
          description="The record may have been removed or the link may be incorrect."
          action={<Link className="admin-button admin-button--secondary" to="/admin/applications"><ArrowLeft size={14} /> All applications</Link>}
        />
      </section>
    );
  }

  const assignedId = application.assignedOfficerId || application.assignedToId;
  const assignedUser = assignedId ? officers.find((user) => user.id === assignedId || user.userId === assignedId) : null;
  const assignedOfficer = application.assignedOfficerName
    || application.assignedToName
    || assignedUser?.name
    || 'Unassigned';
  const statusHistory = Array.isArray(application.statusHistory) ? application.statusHistory : [];
  const officerNotes = Array.isArray(application.officerNotes) ? application.officerNotes : [];
  const documents = Object.entries(application.documents || {}).flatMap(([slotId, files]) => (
    (Array.isArray(files) ? files : []).map((file) => ({ ...file, slotId }))
  ));
  const isFinal = isFinalizedApplication(application);
  const canAssign = !isFinal && isAssignableApplication(application);
  const applicationDepartmentLabel = application.department || 'an unassigned department';
  const noEligibleOfficerMessage = application.departmentId
    ? `No active officer belongs to ${applicationDepartmentLabel}. Add, activate, or assign an officer to this department before assigning applications.`
    : `This application has no department assigned. Assign it to an active officer to set the department, or update the application department before assignment.`;

  function closeDocumentPreview() {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = '';
    setPreviewTarget(null);
  }

  async function openDocumentPreview(document) {
    const docId = document.docId || document.id;
    if (!docId) return;
    setDocActionError('');
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = '';
    const baseTarget = { name: document.name || 'Document', type: document.type || '' };
    setPreviewTarget({ ...baseTarget, url: null, loading: true, error: '' });
    try {
      const url = await fetchDocumentBlobUrl(docId);
      previewUrlRef.current = url;
      setPreviewTarget({ ...baseTarget, url, loading: false, error: '' });
    } catch (error) {
      setPreviewTarget({
        ...baseTarget,
        url: null,
        loading: false,
        error: getApiErrorMessage(error, 'Preview is not available for this document.'),
      });
    }
  }

  async function handleDocumentDownload(document) {
    const docId = document.docId || document.id;
    if (!docId) return;
    setDocActionError('');
    try {
      await downloadDocumentFile(docId, document.name || 'document');
    } catch (error) {
      setDocActionError(getApiErrorMessage(error, 'Unable to download the document.'));
    }
  }

  async function handleAssign(event) {
    event.preventDefault();
    setAssignNotice('');
    if (assigning) return;
    if (!canAssign) {
      setAssignError(isFinal
        ? 'This application is finalised and cannot be reassigned.'
        : 'Draft applications cannot be assigned.');
      return;
    }
    if (!selectedOfficer) {
      setAssignError('Select an active officer to assign this application.');
      return;
    }
    if (!officers.some((officer) => officer.id === selectedOfficer)) {
      setAssignError('Select an active officer with a valid department for this application.');
      return;
    }
    if (assignedId && assignedId === selectedOfficer) {
      setAssignError('This application is already assigned to the selected officer.');
      return;
    }
    setAssigning(true);
    try {
      const updated = await assignApplication(application.applicationId, { officerId: selectedOfficer });
      setApplication(updated);
      setSelectedOfficer(updated.assignedOfficerId || selectedOfficer);
      setAssignError('');
      setAssignNotice(`Application assigned to ${updated.assignedOfficerName || 'the selected officer'}.`);
    } catch (error) {
      setAssignNotice('');
      setAssignError(getApiErrorMessage(error, 'Unable to assign the application.'));
    } finally {
      setAssigning(false);
    }
  }

  return (
    <section className="admin-page">
      <Link className="admin-text-link admin-application-back" to="/admin/applications"><ArrowLeft size={14} /> All applications</Link>
      <AdminPageHeading
        title={application.approvalName || 'Application details'}
        description={`${application.businessName || 'Business not recorded'} · ${application.id}`}
      />
      <DemoNotice>Application information and review history are read from the shared MongoDB record used by all three portals.</DemoNotice>
      <div className="admin-application-detail-grid">
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h3><FileText aria-hidden="true" size={16} /> Application</h3><p>Shared application record</p></div></div>
          <dl className="admin-application-fields">
            <DetailField label="Application ID" value={application.id} />
            <div><dt>Status</dt><dd><span className={`admin-status admin-status--${application.status}`}>{getApplicationStatusLabel(application.status)}</span></dd></div>
            <DetailField label="Approval type" value={application.approvalName} />
            <DetailField label="Department" value={application.department} />
            <DetailField label="Submitted" value={formatAdminDate(application.submittedAt, timezone)} />
            <DetailField label="Last updated" value={formatAdminDate(application.updatedAt || application.submittedAt, timezone)} />
            <DetailField label="Assigned officer" value={assignedOfficer} />
            <DetailField label="Applicant" value={application.applicantFullName} />
          </dl>
        </section>

        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h3><Building2 aria-hidden="true" size={16} /> Business information</h3><p>Linked business profile</p></div></div>
          <dl className="admin-application-fields">
            <DetailField label="Business name" value={business?.businessName || application.businessName} />
            <DetailField label="Category" value={business?.category || application.businessCategory} />
            <DetailField label="Business type" value={business?.businessType} />
            <DetailField label="Registration number" value={business?.registrationNumber} />
            <DetailField label="State" value={business?.state} />
            <DetailField label="District / city" value={business ? `${business.district || ''}${business.district && business.city ? ', ' : ''}${business.city || ''}` : ''} />
            <DetailField label="Address" value={business?.fullAddress} />
          </dl>
          {!business && <p className="admin-muted">A linked business profile is not available for this record.</p>}
        </section>

        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h3><UserRound aria-hidden="true" size={16} /> Assignment</h3><p>Assign this application to an active officer</p></div></div>
          <dl className="admin-application-fields">
            <DetailField label="Assigned officer" value={assignedOfficer} />
            <DetailField label="Officer ID" value={assignedId} />
            <DetailField label="Department" value={application.department} />
          </dl>
          {isFinal ? (
            <p className="admin-muted" role="status">This application is finalised and cannot be reassigned.</p>
          ) : !canAssign ? (
            <p className="admin-muted" role="status">Draft applications cannot be assigned. Submit the application first.</p>
          ) : (
            <form className="admin-form" onSubmit={handleAssign}>
              <label>Assign to officer
                <select aria-label="Assign to officer" disabled={assigning} onChange={(event) => { setSelectedOfficer(event.target.value); setAssignError(''); setAssignNotice(''); }} value={selectedOfficer}>
                  <option value="">{officers.length ? 'Select an active officer' : 'No eligible officers available'}</option>
                  {officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.name}{officer.department ? ` - ${officer.department}` : ''}</option>)}
                </select>
              </label>
              {!officers.length && <p className="admin-form-hint" role="status">{noEligibleOfficerMessage}</p>}
              {assignError && <ErrorNotice>{assignError}</ErrorNotice>}
              {assignNotice && <p className="admin-success" role="status">{assignNotice}</p>}
              <div className="admin-form-actions"><button className="admin-button admin-button--primary" disabled={assigning || !officers.length || (Boolean(assignedId) && selectedOfficer === assignedId)} type="submit">{assigning ? 'Assigning...' : 'Assign application'}</button></div>
            </form>
          )}
        </section>

        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h3><CalendarDays aria-hidden="true" size={16} /> Submitted documents</h3><p>Document metadata linked to this application</p></div></div>
          {docActionError && <ErrorNotice>{docActionError}</ErrorNotice>}
          {documents.length ? (
            <ul className="admin-application-documents">
              {documents.map((document, index) => (
                <li key={document.docId || document.id || `${document.slotId}-${document.name}-${index}`}>
                  <FileText aria-hidden="true" size={14} />
                  <span><strong>{document.name || 'Unnamed document'}</strong><small>{document.slotId}</small></span>
                  <small>{document.size ? `${Math.max(1, Math.round(document.size / 1024))} KB` : 'Metadata only'}</small>
                  <div className="admin-document-actions">
                    <button aria-label={`Preview ${document.name || 'document'}`} className="admin-icon-button" onClick={() => openDocumentPreview(document)} title="Preview document" type="button"><Eye size={15} /></button>
                    <button aria-label={`Download ${document.name || 'document'}`} className="admin-icon-button" onClick={() => handleDocumentDownload(document)} title="Download document" type="button"><Download size={15} /></button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="admin-muted">No document metadata is attached to this application.</p>}
        </section>

        <section className="admin-panel admin-application-history">
          <div className="admin-panel-heading"><div><h3><Clock3 aria-hidden="true" size={16} /> Application history</h3><p>Status changes recorded in the shared application</p></div></div>
          {statusHistory.length ? (
            <ol className="admin-application-history-list">
              {statusHistory.map((event, index) => (
                <li key={`${event.status}-${event.at}-${index}`}>
                  <span className={`admin-status admin-status--${event.status}`}>{getApplicationStatusLabel(event.status)}</span>
                  <p>{event.note || 'Status updated in the workflow.'}</p>
                  <time dateTime={event.at}>{formatAdminDate(event.at, timezone)}</time>
                </li>
              ))}
            </ol>
          ) : <p className="admin-muted">No status history has been recorded yet.</p>}
          {application.officerRemarks?.length > 0 && (
            <>
              <h4 className="admin-application-remarks-title">Owner-visible officer remarks</h4>
              <ul className="admin-application-remarks">
                {application.officerRemarks.map((remark, index) => (
                  <li key={`${remark.at}-${index}`}><p>{remark.text}</p><time dateTime={remark.at}>{formatAdminDate(remark.at, timezone)}</time></li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="admin-panel admin-application-notes" aria-labelledby="admin-internal-notes-title">
          <div className="admin-panel-heading">
            <div>
              <h3 id="admin-internal-notes-title"><ShieldAlert aria-hidden="true" size={16} /> Internal Officer Notes</h3>
              <p>Notes recorded by the assigned department officer</p>
            </div>
            <span className="admin-readonly-label">ADMIN READ-ONLY ACCESS</span>
          </div>
          {officerNotes.length ? (
            <ul className="admin-application-notes-list">
              {officerNotes.map((note, index) => (
                <li key={`${note.at}-${index}`}>
                  <p>{note.text}</p>
                  <div className="admin-application-note-meta">
                    <span><strong>Officer</strong> {note.officerName || '—'}</span>
                    <span><strong>Department</strong> {note.department || '—'}</span>
                    <time dateTime={note.at}>{formatAdminDate(note.at, timezone)}</time>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-muted">No internal officer notes have been recorded for this application.</p>
          )}
        </section>
      </div>
      {previewTarget && (
        <Modal isOpen onClose={closeDocumentPreview} title={`Document preview: ${previewTarget.name}`} className="admin-doc-modal">
          {previewTarget.loading ? (
            <p className="admin-muted" role="status">Loading document preview…</p>
          ) : previewTarget.error ? (
            <ErrorNotice>{previewTarget.error}</ErrorNotice>
          ) : previewTarget.url ? (
            String(previewTarget.type).startsWith('image/') ? (
              <img alt={previewTarget.name} className="admin-doc-preview-image" src={previewTarget.url} />
            ) : (
              <iframe className="admin-doc-preview-frame" src={previewTarget.url} title={previewTarget.name} />
            )
          ) : (
            <p className="admin-muted">No preview is available for this document.</p>
          )}
        </Modal>
      )}
    </section>
  );
}

export default AdminApplicationDetails;
