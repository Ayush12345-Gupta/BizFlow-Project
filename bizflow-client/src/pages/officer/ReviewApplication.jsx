import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  CircleCheck,
  CircleX,
  Clock3,
  FileCheck2,
  FileText,
  Info,
  MessageSquareText,
  RotateCw,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import Modal from '../../components/common/Modal.jsx';
import {
  APPLICATION_STATUSES,
  formatAppDate,
  getApplicationStatusLabel,
  getDocumentSlotsForApproval,
} from '../../data/applicationsDemoData.js';
import { VERIFICATION_STATUSES } from '../../data/documentsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import {
  addInternalNote,
  getOfficerApplication,
  getOfficerIdentity,
  updateApplicationStatus,
} from '../../services/officerReviewService.js';
import { fetchDocumentBlobUrl, getCurrentVersion, verifyDocument } from '../../services/documentService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { isImageType } from '../../data/documentsDemoData.js';
import { getAvailableOfficerActionStatuses } from '../../utils/officerActions.js';

const ACTION_OPTIONS = [
  { status: APPLICATION_STATUSES.UNDER_REVIEW, label: 'Move to Under Review', icon: RotateCw },
  { status: APPLICATION_STATUSES.ACTION_REQUIRED, label: 'Request Corrections', icon: AlertTriangle },
  { status: APPLICATION_STATUSES.APPROVED, label: 'Approve Application', icon: CircleCheck },
  { status: APPLICATION_STATUSES.REJECTED, label: 'Reject Application', icon: CircleX },
];

const FIELD_LABELS = {
  applicationPurpose: 'Application purpose',
  operationalNotes: 'Business activity / scope notes',
  foodActivityType: 'Food activity type',
  premisesType: 'Premises type',
  productionCategory: 'Production category',
  workerCountRange: 'Approximate worker count',
  outletType: 'Outlet type',
  serviceMode: 'Service delivery mode',
  businessStage: 'Business stage',
  activityCategory: 'Activity category',
};

function formatFieldLabel(key) {
  return FIELD_LABELS[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}

function StatusBadge({ status, label }) {
  const statusClass = String(status || 'unknown').toLowerCase().replace(/_/g, '-');
  return <span className={`officer-status-badge officer-status-badge--${statusClass}`}>{label}</span>;
}

function DocumentStatus({ status }) {
  const labels = {
    [VERIFICATION_STATUSES.VERIFIED]: 'Verified',
    [VERIFICATION_STATUSES.PENDING]: 'Pending verification',
    [VERIFICATION_STATUSES.REJECTED]: 'Rejected',
    [VERIFICATION_STATUSES.REQUIRES_CORRECTION]: 'Requires correction',
    [VERIFICATION_STATUSES.EXPIRING_SOON]: 'Expiring soon',
  };
  const statusClass = String(status || 'pending').toLowerCase().replace(/_/g, '-');
  return <span className={`officer-document-status officer-document-status--${statusClass}`}>{labels[status] || 'Pending verification'}</span>;
}

function getApplicationDocuments(application, documents) {
  const linkedDocuments = documents.filter((document) => document.applicationId === application.id);
  const rows = linkedDocuments.map((document) => ({
    key: document.id,
    file: {
      id: document.id,
      docId: document.id,
      name: document.name,
      size: document.size,
      type: document.type,
    },
    slotId: document.slotId || '',
    slotLabel: document.slotLabel || document.documentType || 'Supporting document',
    linkedDocument: document,
  }));
  const applicationFiles = Object.entries(application.documents || {}).flatMap(([slotId, files]) => (
    (Array.isArray(files) ? files : []).map((file) => ({ slotId, file }))
  ));

  applicationFiles.forEach(({ file, slotId }) => {
    const linkedDocument = linkedDocuments.find((document) => (
      (file.docId && document.id === file.docId)
      || (!file.docId
        && document.slotId === slotId
        && document.name === file.name
        && document.size === file.size)
    ));
    if (linkedDocument) {
      const row = rows.find((item) => item.key === linkedDocument.id);
      if (row) {
        row.key = file.docId || file.id || linkedDocument.id;
        row.slotId = slotId;
      }
      return;
    }

    rows.push({
      key: file.docId || file.id || `${slotId}-${file.name}`,
      file,
      slotId,
      slotLabel: '',
      linkedDocument: null,
    });
  });

  return rows;
}

function OfficerReviewApplication() {
  const { applicationId } = useParams();
  const navigate = useNavigate();
  const {
    applications = [],
    setApplications,
    applicationStorageError = '',
    businesses = [],
    documents = [],
    setDocuments = () => {},
    approvals = [],
  } = useOutletContext();
  const { user } = useAuth();
  const approvalCatalogue = approvals;
  const officer = getOfficerIdentity(user);
  const contextApplication = applications.find((record) => record.id === applicationId);
  const [fetchedApplication, setFetchedApplication] = useState(null);
  const [fetchState, setFetchState] = useState({ loading: false, error: '' });
  const application = contextApplication || (fetchedApplication?.id === applicationId ? fetchedApplication : null);
  const business = application && businesses.find((record) => record.id === application.businessId);
  const approval = approvalCatalogue.find((record) => record.id === application?.approvalId);
  const formValues = application?.formValues || {};
  const slots = getDocumentSlotsForApproval(approval);
  const documentRows = useMemo(
    () => (application ? getApplicationDocuments(application, documents) : []),
    [application, documents],
  );
  const [actionRequest, setActionRequest] = useState(null);
  const [actionReason, setActionReason] = useState('');
  const [actionInternalNote, setActionInternalNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [internalNoteError, setInternalNoteError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (contextApplication || !applicationId) return undefined;
    let active = true;
    setFetchState({ loading: true, error: '' });
    getOfficerApplication(applicationId)
      .then((record) => {
        if (!active) return;
        setFetchedApplication(record);
        setFetchState({ loading: false, error: '' });
      })
      .catch((error) => {
        if (!active) return;
        setFetchState({
          loading: false,
          error: getApiErrorMessage(error, 'This record is no longer available in the shared workspace.'),
        });
      });
    return () => { active = false; };
  }, [applicationId, contextApplication]);

  function replaceApplication(updatedApplication) {
    if (!updatedApplication) return;
    setApplications((current) => current.map((record) => (
      record.id === updatedApplication.id ? updatedApplication : record
    )));
    setFetchedApplication((current) => (
      current && current.id === updatedApplication.id ? updatedApplication : current
    ));
  }

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setPreviewUrl('');
    setPreviewError('');
    if (!selectedDocument) {
      setPreviewLoading(false);
      return undefined;
    }
    const linkedDocument = selectedDocument.linkedDocument;
    if (!linkedDocument) {
      setPreviewLoading(false);
      setPreviewError('This document record is not linked to a stored file.');
      return undefined;
    }
    setPreviewLoading(true);
    const version = getCurrentVersion(linkedDocument);
    fetchDocumentBlobUrl(linkedDocument.id, version?.id || null)
      .then((url) => {
        objectUrl = url;
        if (active) {
          setPreviewUrl(url);
          setPreviewLoading(false);
        } else {
          URL.revokeObjectURL(url);
        }
      })
      .catch((error) => {
        if (active) {
          setPreviewUrl('');
          setPreviewLoading(false);
          setPreviewError(getApiErrorMessage(error, 'The document file could not be loaded. It may no longer be stored on the server.'));
        }
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedDocument]);

  const isTerminal = [APPLICATION_STATUSES.APPROVED, APPLICATION_STATUSES.REJECTED].includes(application?.status);
  const availableActionStatuses = getAvailableOfficerActionStatuses(application?.status);
  const availableActions = ACTION_OPTIONS.filter(({ status }) => availableActionStatuses.includes(status));
  const applicantFields = [
    ['Full name', application?.applicantFullName || formValues.applicantFullName],
    ['Designation', application?.applicantDesignation || formValues.applicantDesignation],
    ['Email', application?.applicantEmail || formValues.applicantEmail],
    ['Phone', application?.applicantPhone || formValues.applicantPhone],
    ['ID type', application?.applicantIdType || formValues.applicantIdType],
    ['ID number', application?.applicantIdNumber || formValues.applicantIdNumber],
    ['Correspondence address', application?.correspondenceAddress || formValues.correspondenceAddress],
  ].filter(([, value]) => value);
  const submittedFields = Object.entries(formValues).filter(([key, value]) => (
    !['businessId', 'approvalId', 'declarationAccepted'].includes(key)
    && !key.startsWith('applicant')
    && String(value || '').trim()
  ));

  function openAction(action) {
    setActionRequest(action);
    setActionReason('');
    setActionInternalNote('');
    setActionError('');
  }

  function closeAction() {
    setActionRequest(null);
    setActionReason('');
    setActionInternalNote('');
    setActionError('');
  }

  async function confirmStatusAction(event) {
    event.preventDefault();
    if (!application || !actionRequest) return;
    const requiresReason = [
      APPLICATION_STATUSES.REJECTED,
      APPLICATION_STATUSES.ACTION_REQUIRED,
    ].includes(actionRequest.status);
    if (requiresReason && !actionReason.trim()) {
      setActionError(actionRequest.status === APPLICATION_STATUSES.REJECTED
        ? 'Enter a reason before rejecting this application.'
        : 'Explain which corrections are required.');
      return;
    }

    try {
      const updatedApplication = await updateApplicationStatus(application.applicationId || application.id, {
        status: actionRequest.status,
        reason: actionReason,
        internalNote: actionInternalNote,
      });
      replaceApplication(updatedApplication);
      setNotice(`${getApplicationStatusLabel(actionRequest.status)} saved.`);
      closeAction();
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to update the application status.'));
    }
  }

  async function saveInternalNote(event) {
    event.preventDefault();
    if (!internalNote.trim()) {
      setInternalNoteError('Write a note before saving.');
      return;
    }
    if (!application) return;
    try {
      const updatedApplication = await addInternalNote(application.applicationId || application.id, internalNote.trim());
      replaceApplication(updatedApplication);
      setInternalNote('');
      setInternalNoteError('');
      setNotice('Private officer note saved. It is not shown to the business owner.');
    } catch (error) {
      setInternalNoteError(getApiErrorMessage(error, 'Unable to save the internal note.'));
    }
  }

  async function updateDocumentStatus(row, status) {
    if (!application) return;
    const labels = {
      [VERIFICATION_STATUSES.VERIFIED]: 'Verified',
      [VERIFICATION_STATUSES.REJECTED]: 'Rejected',
      [VERIFICATION_STATUSES.REQUIRES_CORRECTION]: 'Requires correction',
    };
    if (!row.linkedDocument) {
      setNotice('This document record is not linked to a stored file.');
      return;
    }
    try {
      const result = await verifyDocument(row.linkedDocument.id, { status });
      if (result.application) {
        replaceApplication(result.application);
      }
      if (result.document) {
        setDocuments((current) => current.map((document) => (
          document.id === result.document.id ? result.document : document
        )));
      }
      setNotice(`${row.file.name} marked ${labels[status].toLowerCase()}.`);
    } catch (error) {
      setNotice(getApiErrorMessage(error, 'Unable to update the document verification status.'));
    }
  }

  if (!application) {
    return (
      <section className="officer-page">
        <div className="officer-empty-state officer-empty-panel">
          <FileText aria-hidden="true" size={25} />
          <strong>{fetchState.loading ? 'Loading application…' : 'Application not found'}</strong>
          <span>
            {fetchState.loading
              ? 'Fetching the application from the shared workspace.'
              : fetchState.error || 'This record is no longer available in shared browser storage.'}
          </span>
          <Link className="officer-secondary-button" to="/officer/applications">Back to assigned applications</Link>
        </div>
      </section>
    );
  }

  if (application.status === APPLICATION_STATUSES.DRAFT) {
    return (
      <section className="officer-page">
        <div className="officer-empty-state officer-empty-panel">
          <FileText aria-hidden="true" size={25} />
          <strong>Drafts are not available for officer review</strong>
          <span>Only submitted applications in the shared workspace appear in the officer queue.</span>
          <Link className="officer-secondary-button" to="/officer/applications">Back to assigned applications</Link>
        </div>
      </section>
    );
  }

  const currentStatusLabel = getApplicationStatusLabel(application.status);
  const slotsById = new Map(slots.map((slot) => [slot.id, slot.label]));
  const reviewableFields = submittedFields.map(([key, value]) => ({
    label: formatFieldLabel(key),
    value: String(value),
  }));
  const previewDocument = selectedDocument?.linkedDocument
    ? documents.find((document) => document.id === selectedDocument.linkedDocument.id) || selectedDocument.linkedDocument
    : null;
  const previewVersion = previewDocument ? getCurrentVersion(previewDocument) : null;
  const previewName = selectedDocument?.file?.name || previewDocument?.name || 'Document';
  const previewType = previewVersion?.type || previewDocument?.type || selectedDocument?.file?.type || '';
  const previewIsImage = isImageType(previewType, previewName);
  const previewIsPdf = previewType === 'application/pdf' || previewName.toLowerCase().endsWith('.pdf');

  return (
    <section aria-labelledby="officer-review-title" className="officer-page officer-review-page">
      <Link className="officer-back-link" to="/officer/applications"><ArrowLeft aria-hidden="true" size={16} /> Back to applications</Link>
      <header className="officer-review-hero">
        <div>
          <span className="officer-application-ref">{application.id}</span>
          <h2 id="officer-review-title">{application.approvalName || 'Application review'}</h2>
          <p>{application.businessName || 'Business not recorded'} · {application.department || 'Department not recorded'}</p>
        </div>
        <div className="officer-review-hero-meta">
          <StatusBadge status={application.status} label={currentStatusLabel} />
          <span>Submitted {formatAppDate(application.submittedAt)}</span>
        </div>
      </header>

      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <Info aria-hidden="true" size={17} />
        <p>Review actions and document verification update the shared BizFlow record. They do not represent an official government decision.</p>
      </div>

      {applicationStorageError && <p className="officer-storage-warning" role="alert">{applicationStorageError}</p>}
      {notice && <p aria-live="polite" className="officer-success-notice" role="status">{notice}</p>}

      <div className="officer-review-layout">
        <div className="officer-review-main">
          <section aria-labelledby="officer-business-details" className="officer-panel">
            <div className="officer-panel-heading">
              <div><h3 id="officer-business-details"><Building2 aria-hidden="true" size={18} /> Business profile</h3></div>
            </div>
            <dl className="officer-detail-grid">
              <div><dt>Business name</dt><dd>{business?.businessName || application.businessName || 'Not recorded'}</dd></div>
              <div><dt>Category</dt><dd>{business?.category || application.businessCategory || 'Not recorded'}</dd></div>
              <div><dt>Business type</dt><dd>{business?.businessType || 'Not recorded'}</dd></div>
              <div><dt>Registration number</dt><dd>{business?.registrationNumber || 'Not recorded'}</dd></div>
              <div><dt>State and district</dt><dd>{business ? `${business.state}, ${business.district}` : 'Not recorded'}</dd></div>
              <div><dt>City and pincode</dt><dd>{business ? `${business.city}, ${business.pincode}` : 'Not recorded'}</dd></div>
              <div className="officer-detail-grid-full"><dt>Full address</dt><dd>{business?.fullAddress || 'Not recorded'}</dd></div>
              <div className="officer-detail-grid-full"><dt>Business description</dt><dd>{business?.description || 'Not recorded'}</dd></div>
            </dl>
          </section>

          <section aria-labelledby="officer-approval-details" className="officer-panel">
            <div className="officer-panel-heading">
              <div><h3 id="officer-approval-details"><FileCheck2 aria-hidden="true" size={18} /> Approval details</h3></div>
            </div>
            <dl className="officer-detail-grid">
              <div><dt>Approval type</dt><dd>{application.approvalName || 'Not recorded'}</dd></div>
              <div><dt>Department</dt><dd>{application.department || 'Not recorded'}</dd></div>
              <div className="officer-detail-grid-full"><dt>Description</dt><dd>{approval?.description || 'Approval details are not available for this record.'}</dd></div>
              <div className="officer-detail-grid-full"><dt>Eligibility information</dt><dd>{approval?.eligibility || 'Not provided for this record.'}</dd></div>
            </dl>
            <p className="officer-inline-demo-note">Approval requirements and eligibility must be verified with the relevant authority.</p>
          </section>

          <section aria-labelledby="officer-submission-details" className="officer-panel">
            <div className="officer-panel-heading">
              <div><h3 id="officer-submission-details"><UserRound aria-hidden="true" size={18} /> Applicant and submitted information</h3></div>
            </div>
            {applicantFields.length > 0 ? (
              <dl className="officer-detail-grid">
                {applicantFields.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{label === 'ID number' ? `••••${String(value).slice(-4)}` : value}</dd>
                  </div>
                ))}
              </dl>
            ) : <p className="officer-muted-copy">Applicant contact details were not recorded in this submission.</p>}
            {reviewableFields.length > 0 && (
              <>
                <h4 className="officer-subsection-heading">Submitted form values</h4>
                <dl className="officer-detail-grid">
                  {reviewableFields.map(({ label, value }) => (
                    <div className="officer-detail-grid-full" key={label}><dt>{label}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              </>
            )}
          </section>

          <section aria-labelledby="officer-documents-title" className="officer-panel">
            <div className="officer-panel-heading">
              <div>
                <h3 id="officer-documents-title"><FileText aria-hidden="true" size={18} /> Uploaded documents</h3>
                <p>Verification statuses are synchronized with the shared Documents module.</p>
              </div>
            </div>
            {documentRows.length === 0 ? (
              <div className="officer-empty-inline"><FileText aria-hidden="true" size={18} /> No uploaded document metadata is attached to this application.</div>
            ) : (
              <div className="officer-document-list">
                {documentRows.map((row) => {
                  const storedReview = application.documentReviews?.[row.key]
                    || application.documentReviews?.[row.file.id];
                  const status = row.linkedDocument?.status || storedReview?.status || VERIFICATION_STATUSES.PENDING;
                  const reviewRemark = row.linkedDocument?.reviewRemark || storedReview?.reviewRemark;
                  return (
                    <article className="officer-document-card" key={row.key}>
                      <div className="officer-document-file">
                        <span className="officer-document-icon"><FileText aria-hidden="true" size={19} /></span>
                        <div>
                          <strong>{row.file.name}</strong>
                          <span>{slotsById.get(row.slotId) || row.slotLabel || 'Supporting document'} · {row.file.size ? `${Math.max(1, Math.round(row.file.size / 1024))} KB` : 'Size unavailable'}</span>
                        </div>
                      </div>
                      <DocumentStatus status={status} />
                      <button className="officer-secondary-button" onClick={() => setSelectedDocument(row)} type="button">Preview</button>
                      <div className="officer-document-actions" aria-label={`Set verification status for ${row.file.name}`}>
                        <button
                          aria-pressed={status === VERIFICATION_STATUSES.VERIFIED}
                          className="officer-document-action officer-document-action--verified"
                          onClick={() => updateDocumentStatus(row, VERIFICATION_STATUSES.VERIFIED)}
                          type="button"
                        >
                          <CheckCircle2 aria-hidden="true" size={15} /> Verified
                        </button>
                        <button
                          aria-pressed={status === VERIFICATION_STATUSES.REQUIRES_CORRECTION}
                          className="officer-document-action officer-document-action--correction"
                          onClick={() => updateDocumentStatus(row, VERIFICATION_STATUSES.REQUIRES_CORRECTION)}
                          type="button"
                        >
                          <RotateCw aria-hidden="true" size={15} /> Requires correction
                        </button>
                        <button
                          aria-pressed={status === VERIFICATION_STATUSES.REJECTED}
                          className="officer-document-action officer-document-action--rejected"
                          onClick={() => updateDocumentStatus(row, VERIFICATION_STATUSES.REJECTED)}
                          type="button"
                        >
                          <CircleX aria-hidden="true" size={15} /> Rejected
                        </button>
                      </div>
                      {reviewRemark && <p className="officer-document-remark">{reviewRemark}</p>}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-labelledby="officer-history-title" className="officer-panel">
            <div className="officer-panel-heading">
              <div><h3 id="officer-history-title"><Clock3 aria-hidden="true" size={18} /> Application history</h3></div>
            </div>
            {(application.statusHistory || []).length === 0 ? (
              <p className="officer-muted-copy">No prior status history is available for this record.</p>
            ) : (
              <ol className="officer-history-list">
                {[...(application.statusHistory || [])].reverse().map((event, index) => (
                  <li key={`${event.status}-${event.at}-${index}`}>
                    <span className="officer-history-marker" />
                    <div><StatusBadge status={event.status} label={getApplicationStatusLabel(event.status)} /><p>{event.note}</p><time dateTime={event.at}>{formatAppDate(event.at)}</time></div>
                  </li>
                ))}
              </ol>
            )}
            <h4 className="officer-subsection-heading"><MessageSquareText aria-hidden="true" size={16} /> Previous review remarks</h4>
            {(application.officerRemarks || []).length === 0 ? (
              <p className="officer-muted-copy">No previous owner-visible review remarks.</p>
            ) : (
              <ul className="officer-review-remarks">
                {[...(application.officerRemarks || [])].reverse().map((remark, index) => (
                  <li key={`${remark.at}-${index}`}><p>{remark.text}</p><time dateTime={remark.at}>{formatAppDate(remark.at)}</time></li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="officer-private-notes-title" className="officer-panel officer-private-panel">
            <div className="officer-panel-heading">
              <div>
                <h3 id="officer-private-notes-title"><ShieldAlert aria-hidden="true" size={18} /> Internal officer notes</h3>
                <p>Private to officers. These notes are never written to owner-visible remarks or timelines.</p>
              </div>
              <span className="officer-private-label">OFFICER ONLY</span>
            </div>
            <form className="officer-note-form" onSubmit={saveInternalNote}>
              <label htmlFor="officer-internal-note">Add a private note</label>
              <textarea
                id="officer-internal-note"
                maxLength={1000}
                onChange={(event) => { setInternalNote(event.target.value); setInternalNoteError(''); }}
                placeholder="Add a note for the internal review team..."
                value={internalNote}
              />
              {internalNoteError && <span className="officer-field-error" role="alert">{internalNoteError}</span>}
              <button className="officer-primary-button" type="submit">Save internal note</button>
            </form>
            {(application.officerNotes || []).length > 0 && (
              <ul className="officer-private-notes">
                {[...(application.officerNotes || [])].reverse().map((note, index) => (
                  <li key={`${note.at}-${index}`}><p>{note.text}</p><small>{note.officerName || note.officerId} · {formatAppDate(note.at)}</small></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="officer-review-aside">
          <section className="officer-panel officer-decision-panel">
            <span className="officer-eyebrow">REVIEW WORKFLOW</span>
            <h3>Application decision</h3>
            <p>All actions below update the shared application record and owner-visible status history.</p>
            {isTerminal ? (
              <div className="officer-terminal-message"><CheckCircle2 aria-hidden="true" size={18} /> This application is already {currentStatusLabel.toLowerCase()}.</div>
            ) : (
              <div className="officer-decision-actions">
                {availableActions.map(({ icon: Icon, label, status }) => (
                  <button
                    className={`officer-decision-button officer-decision-button--${status}`}
                    key={status}
                    onClick={() => openAction({ status, label })}
                    type="button"
                  >
                    <Icon aria-hidden="true" size={17} /> {label}
                  </button>
                ))}
              </div>
            )}
            <div className="officer-decision-footnote"><AlertTriangle aria-hidden="true" size={15} /> Actions update the BizFlow record only. No government authority is contacted.</div>
          </section>
          <section className="officer-panel officer-sla-panel">
            <span className="officer-eyebrow">RECORD SUMMARY</span>
            <h3>Review details</h3>
            <dl>
              <div><dt>Application ID</dt><dd>{application.id}</dd></div>
              <div><dt>Submitted</dt><dd>{formatAppDate(application.submittedAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{formatAppDate(application.updatedAt)}</dd></div>
              <div><dt>Assigned officer</dt><dd>{officer.name}</dd></div>
              <div><dt>Department</dt><dd>{officer.department}</dd></div>
              <div><dt>Workflow</dt><dd>BizFlow workflow</dd></div>
            </dl>
          </section>
        </aside>
      </div>

      <Modal
        className="officer-action-dialog"
        isOpen={Boolean(actionRequest)}
        onClose={closeAction}
        title={`Confirm ${actionRequest?.label || 'review action'}`}
      >
        {actionRequest && (
          <form className="officer-confirm-form" onSubmit={confirmStatusAction}>
            <p>
              This will update <strong>{application.id}</strong> to <strong>{getApplicationStatusLabel(actionRequest.status)}</strong> in the shared workspace.
            </p>
            {[
              APPLICATION_STATUSES.REJECTED,
              APPLICATION_STATUSES.ACTION_REQUIRED,
            ].includes(actionRequest.status) ? (
              <label>
                {actionRequest.status === APPLICATION_STATUSES.REJECTED ? 'Rejection reason' : 'Correction explanation'}
                <textarea
                  autoFocus
                  maxLength={1000}
                  onChange={(event) => { setActionReason(event.target.value); setActionError(''); }}
                  placeholder={actionRequest.status === APPLICATION_STATUSES.REJECTED ? 'Explain why this application is rejected...' : 'List the documents or information that should be corrected...'}
                  value={actionReason}
                />
              </label>
            ) : (
              <label>
                Owner-visible remark (optional)
                <textarea
                  maxLength={1000}
                  onChange={(event) => { setActionReason(event.target.value); setActionError(''); }}
                  placeholder={actionRequest.status === APPLICATION_STATUSES.UNDER_REVIEW
                    ? 'Add an update for the business owner...'
                    : 'Share an optional note with the business owner...'}
                  value={actionReason}
                />
              </label>
            )}
            <label>
              Internal note (officer-only, optional)
              <textarea
                maxLength={1000}
                onChange={(event) => setActionInternalNote(event.target.value)}
                placeholder="Add a private note for the officer team..."
                value={actionInternalNote}
              />
            </label>
            {actionError && <span className="officer-field-error" role="alert">{actionError}</span>}
            <p className="officer-confirm-disclaimer">This action updates BizFlow only — it is not submitted to a government department.</p>
            <div className="officer-confirm-actions">
              <button className="officer-secondary-button" onClick={closeAction} type="button">Cancel</button>
              <button className={`officer-primary-button${actionRequest.status === APPLICATION_STATUSES.REJECTED ? ' officer-primary-button--danger' : ''}`} type="submit">
                Confirm {actionRequest.label}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        className="officer-preview-dialog"
        isOpen={Boolean(selectedDocument)}
        onClose={() => setSelectedDocument(null)}
        title={selectedDocument?.file.name || 'Document preview'}
      >
        {selectedDocument && (
          <div className="officer-preview-content">
            {previewLoading ? (
              <div className="officer-preview-unavailable">
                <FileText aria-hidden="true" size={28} />
                <strong>Loading preview…</strong>
                <p>Fetching the secure document preview from the server.</p>
              </div>
            ) : previewUrl && previewIsPdf ? (
              <iframe
                className="officer-pdf-preview"
                src={previewUrl}
                title={`Preview of ${previewName}`}
              />
            ) : previewUrl && previewIsImage ? (
              <img alt={`Preview of ${previewName}`} className="officer-image-preview" src={previewUrl} />
            ) : (
              <div className="officer-preview-unavailable">
                <FileText aria-hidden="true" size={28} />
                <strong>Preview not available</strong>
                <p>{previewError || (previewUrl ? 'Preview is not available for this file type.' : 'The document file is unavailable on the server.')}</p>
              </div>
            )}
            <dl className="officer-preview-metadata">
              <div><dt>Document category</dt><dd>{slotsById.get(selectedDocument.slotId) || selectedDocument.slotLabel}</dd></div>
              <div><dt>File type</dt><dd>{previewType || 'Not recorded'}</dd></div>
              <div><dt>Verification</dt><dd><DocumentStatus status={previewDocument?.status || application.documentReviews?.[selectedDocument.key]?.status || application.documentReviews?.[selectedDocument.file.id]?.status || VERIFICATION_STATUSES.PENDING} /></dd></div>
            </dl>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default OfficerReviewApplication;
