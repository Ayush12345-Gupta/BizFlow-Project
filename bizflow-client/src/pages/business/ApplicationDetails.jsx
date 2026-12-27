import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  Info,
  MessageSquareText,
  Paperclip,
  UploadCloud,
  UserRound,
} from 'lucide-react';
import {
  APPLICATION_STATUSES,
  formatAppDate,
  getApplicationStatusLabel,
  getDocumentSlotsForApproval,
} from '../../data/applicationsDemoData.js';
import { DOC_STATUS_LABELS } from '../../data/documentsDemoData.js';
import { getApplication, submitApplication } from '../../services/applicationService.js';
import { downloadDocumentFile, replaceDocument } from '../../services/documentService.js';
import { getApiErrorMessage } from '../../services/api.js';

function Row({ label, value }) {
  return (
    <div className="app-detail-row">
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
    </div>
  );
}

function ApplicationDetails() {
  const { applicationId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { applications = [], businesses = [], approvals = [], refreshData = async () => {} } = useOutletContext();
  const approvalCatalogue = approvals;
  const contextApplication = applications.find((record) => record.id === applicationId);
  const [fetchedApplication, setFetchedApplication] = useState(null);
  const [fetchState, setFetchState] = useState({ loading: false, error: '' });
  const application = contextApplication || (fetchedApplication?.id === applicationId ? fetchedApplication : null);
  const listLocation = `/business/applications${location.search}`;
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [acting, setActing] = useState(false);

  useEffect(() => {
    if (contextApplication || !applicationId) return undefined;
    let active = true;
    setFetchState({ loading: true, error: '' });
    getApplication(applicationId)
      .then((record) => {
        if (!active) return;
        setFetchedApplication(record);
        setFetchState({ loading: false, error: '' });
      })
      .catch((error) => {
        if (!active) return;
        setFetchState({
          loading: false,
          error: getApiErrorMessage(error, 'This application could not be found in the current workspace.'),
        });
      });
    return () => { active = false; };
  }, [applicationId, contextApplication]);

  async function refreshFetchedDetail() {
    if (contextApplication) return;
    try {
      setFetchedApplication(await getApplication(applicationId));
    } catch {
      // Keep existing view if the follow-up fetch fails.
    }
  }

  async function handleDownload(doc) {
    setActionError('');
    try {
      await downloadDocumentFile(doc.id, doc.name);
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to download the document.'));
    }
  }

  async function handleReplace(docId, file) {
    if (!file) return;
    setActing(true);
    setActionError('');
    setActionMessage('');
    try {
      await replaceDocument(docId, { file, note: 'Corrected document uploaded' });
      await refreshData();
      await refreshFetchedDetail();
      setActionMessage('Corrected document uploaded. You can now resubmit the application.');
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to upload the corrected document.'));
    } finally {
      setActing(false);
    }
  }

  async function handleResubmit() {
    if (!application) return;
    setActing(true);
    setActionError('');
    setActionMessage('');
    try {
      await submitApplication(application.applicationId || application.id);
      await refreshData();
      await refreshFetchedDetail();
      setActionMessage('Application resubmitted for officer review.');
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Unable to resubmit the application.'));
    } finally {
      setActing(false);
    }
  }

  if (!application) {
    return (
      <section className="app-detail-page">
        <button className="app-detail-back" onClick={() => navigate(listLocation)} type="button">
          <ArrowLeft aria-hidden="true" size={14} /> Back to My Applications
        </button>
        <div className="apps-empty">
          <h3>{fetchState.loading ? 'Loading application…' : 'Application not found'}</h3>
          <p>
            {fetchState.loading
              ? 'Fetching the application from the shared workspace.'
              : fetchState.error || 'This application could not be found in the current workspace.'}
          </p>
          <Link className="business-primary-button" to={listLocation}>Go to My Applications</Link>
        </div>
      </section>
    );
  }

  const isDraft = application.status === APPLICATION_STATUSES.DRAFT;
  const isCorrection = application.status === APPLICATION_STATUSES.ACTION_REQUIRED;
  const business = businesses.find((record) => record.id === application.businessId);
  const approval = approvalCatalogue.find((record) => record.id === application.approvalId);
  const formValues = application.formValues || {};
  const documentSlots = getDocumentSlotsForApproval(approval);
  const documents = Object.entries(application.documents || {});
  const documentLabels = new Map(documentSlots.map((slot) => [slot.id, slot.label]));
  const statusHistory = application.statusHistory || [];
  const timeline = application.timeline || [];
  const officerRemarks = application.officerRemarks || [];
  const documentList = application.documentList || [];
  const openCorrections = (application.correctionRequests || []).filter((request) => request.status === 'open');
  const draftUrl = `/business/applications/new?draft=${encodeURIComponent(application.id)}`;

  return (
    <section aria-labelledby="application-detail-title" className="app-detail-page">
      <button className="app-detail-back" onClick={() => navigate(listLocation)} type="button">
        <ArrowLeft aria-hidden="true" size={14} /> Back to My Applications
      </button>

      <header className="app-detail-hero">
        <div>
          <span className="app-detail-ref">{application.id}</span>
          <h2 id="application-detail-title">{application.approvalName || 'Application'}</h2>
          <p>{application.businessName || 'Business not recorded'} · {application.department || 'Department not recorded'}</p>
        </div>
        <div className="app-detail-status-block">
          <span className={`apps-status apps-status--${application.status}`}>
            {getApplicationStatusLabel(application.status)}
          </span>
          <span className="app-detail-date">
            <Calendar aria-hidden="true" size={12} />
            {isDraft ? `Last updated ${formatAppDate(application.updatedAt)}` : `Submitted ${formatAppDate(application.submittedAt)}`}
          </span>
          {isDraft && (
            <Link className="business-primary-button" to={draftUrl}>Continue application</Link>
          )}
        </div>
      </header>

      <div className="app-detail-demo-warning" role="note">
        <AlertTriangle aria-hidden="true" size={16} />
        <p>Application status, timeline events, document reviews and officer remarks are synced with your BizFlow application record.</p>
      </div>

      {actionMessage && <p className="business-feedback" role="status"><CheckCircle2 aria-hidden="true" size={16} /> {actionMessage}</p>}
      {actionError && <p className="application-storage-warning" role="alert">{actionError}</p>}

      <div className="app-detail-grid">
        <section className="app-detail-card">
          <h3><FileText aria-hidden="true" size={15} /> Application information</h3>
          <dl className="app-detail-definition-grid">
            <Row label="Application ID" value={application.id} />
            <Row label="Status" value={getApplicationStatusLabel(application.status)} />
            <Row label="Created" value={formatAppDate(application.createdAt || application.submittedAt || application.updatedAt)} />
            <Row label="Last updated" value={formatAppDate(application.updatedAt)} />
            {!isDraft && <Row label="Submission date" value={formatAppDate(application.submittedAt)} />}
            <Row label="Application purpose" value={formValues.applicationPurpose} />
            <div className="app-detail-row app-detail-row--full">
              <Row label="Business activity / scope notes" value={formValues.operationalNotes} />
            </div>
          </dl>
        </section>

        <section className="app-detail-card">
          <h3><Building2 aria-hidden="true" size={15} /> Business details</h3>
          <dl className="app-detail-definition-grid">
            <Row label="Business name" value={application.businessName} />
            <Row label="Category" value={business?.category || application.businessCategory} />
            <Row label="Business type" value={business?.businessType} />
            <Row label="Registration number" value={business?.registrationNumber} />
            <Row label="State" value={business?.state} />
            <Row label="District / city" value={business ? `${business.district}, ${business.city}` : ''} />
            <div className="app-detail-row app-detail-row--full">
              <Row label="Business address" value={business?.fullAddress} />
            </div>
          </dl>
          {!business && <p className="app-detail-subnote">This application refers to a business profile not included in your current portfolio.</p>}
        </section>

        <section className="app-detail-card">
          <h3><CheckCircle2 aria-hidden="true" size={15} /> Approval details</h3>
          <dl className="app-detail-definition-grid">
            <Row label="Approval name" value={application.approvalName} />
            <Row label="Department" value={application.department} />
            <div className="app-detail-row app-detail-row--full">
              <Row label="Description" value={approval?.description || 'Approval details are not available for this record.'} />
            </div>
            <div className="app-detail-row app-detail-row--full">
              <Row label="Eligibility information" value={approval?.eligibility || 'Not provided for this record.'} />
            </div>
          </dl>
          <p className="app-detail-subnote">Approval information is illustrative and unverified. Confirm current requirements with the relevant authority.</p>
        </section>

        <section className="app-detail-card">
          <h3><UserRound aria-hidden="true" size={15} /> Applicant details</h3>
          <dl className="app-detail-definition-grid">
            <Row label="Full name" value={application.applicantFullName} />
            <Row label="Designation" value={application.applicantDesignation} />
            <Row label="Email" value={application.applicantEmail} />
            <Row label="Phone" value={application.applicantPhone} />
            <Row label="ID type" value={application.applicantIdType} />
            <Row label="ID number" value={application.applicantIdNumber ? `••••${String(application.applicantIdNumber).slice(-4)}` : ''} />
            <div className="app-detail-row app-detail-row--full">
              <Row label="Correspondence address" value={application.correspondenceAddress} />
            </div>
          </dl>
        </section>

        <section className="app-detail-card app-detail-card--full">
          <h3><Paperclip aria-hidden="true" size={15} /> Uploaded documents</h3>
          {documentList.length === 0 && documents.length === 0 ? (
            <p className="app-detail-subnote">No documents have been uploaded for this application.</p>
          ) : (
            <ul className="app-detail-documents">
              {documentList.length > 0 ? documentList.map((doc) => (
                <li key={doc.id}>
                  <FileText aria-hidden="true" size={14} />
                  <span>
                    <strong>{doc.slotLabel || doc.documentType || 'Supporting document'}</strong>{doc.name}
                    {doc.status && <small className={`app-document-review app-document-review--${doc.status}`}>{DOC_STATUS_LABELS[doc.status] || doc.status}</small>}
                    {doc.reviewRemark && <small>{doc.reviewRemark}</small>}
                  </span>
                  <span className="doc-actions">
                    <button type="button" className="business-secondary-button" onClick={() => handleDownload(doc)}>
                      <Download aria-hidden="true" size={13} /> Download
                    </button>
                    {isCorrection && (
                      <label className="business-secondary-button">
                        <UploadCloud aria-hidden="true" size={13} /> {acting ? 'Uploading…' : 'Upload corrected copy'}
                        <input
                          accept=".pdf,.jpg,.jpeg,.png"
                          disabled={acting}
                          hidden
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) handleReplace(doc.id, file);
                          }}
                          type="file"
                        />
                      </label>
                    )}
                  </span>
                </li>
              )) : documents.flatMap(([slotId, files]) => files.map((file) => (
                <li key={file.id || `${slotId}-${file.name}`}>
                  <FileText aria-hidden="true" size={14} />
                  <span>
                    <strong>{documentLabels.get(slotId) || 'Supporting document'}</strong>{file.name}
                    {application.documentReviews?.[file.docId || file.id || `${slotId}:${file.name}`] && (
                      <small className={`app-document-review app-document-review--${application.documentReviews[file.docId || file.id || `${slotId}:${file.name}`].status}`}>
                        {DOC_STATUS_LABELS[application.documentReviews[file.docId || file.id || `${slotId}:${file.name}`].status] || 'Pending verification'}
                      </small>
                    )}
                  </span>
                  <small>{file.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : 'Metadata only'}</small>
                </li>
              )))}
            </ul>
          )}
          {isCorrection && (
            <div className="new-app-actions" style={{ marginTop: '1rem' }}>
              <p className="app-detail-subnote">After uploading corrected documents, resubmit the application so the assigned officer can review the updates.</p>
              <button className="business-primary-button" disabled={acting} onClick={handleResubmit} type="button">
                {acting ? 'Resubmitting…' : 'Resubmit application'}
              </button>
            </div>
          )}
        </section>

        {openCorrections.length > 0 && (
          <section className="app-detail-card app-detail-card--full">
            <h3><MessageSquareText aria-hidden="true" size={15} /> Correction requests</h3>
            <ul className="app-officer-remarks">
              {openCorrections.map((request, index) => (
                <li key={`${request.at || request.requestedAt}-${index}`}>
                  <p>{request.message}</p>
                  <time dateTime={request.at || request.requestedAt}>{formatAppDate(request.at || request.requestedAt)}</time>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!isDraft && (
          <section aria-label="Application progress timeline" className="app-detail-card app-detail-card--full">
            <h3><Clock3 aria-hidden="true" size={15} /> Application progress timeline</h3>
            {timeline.length > 0 ? (
              <ol className="app-progress-timeline">
                {timeline.map((event, index) => (
                  <li className={event.complete ? 'is-complete' : ''} key={`${event.label}-${index}`}>
                    <span aria-hidden="true" className="app-progress-marker">{event.complete ? <CheckCircle2 size={15} /> : null}</span>
                    <div><strong>{event.label}</strong><small>{event.at ? formatAppDate(event.at) : 'Not started'}</small></div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="app-detail-subnote">No timeline events are available for this application.</p>
            )}
          </section>
        )}

        <section className="app-detail-card app-detail-card--full">
          <h3><Info aria-hidden="true" size={15} /> Status history</h3>
          {statusHistory.length > 0 ? (
            <ol className="app-status-history">
              {statusHistory.map((event, index) => (
                <li key={`${event.status}-${event.at}-${index}`}>
                  <span className={`apps-status apps-status--${event.status}`}>{getApplicationStatusLabel(event.status)}</span>
                  <p>{event.note}</p>
                  <time dateTime={event.at}>{formatAppDate(event.at)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="app-detail-subnote">No status changes have been recorded.</p>
          )}
        </section>

        <section className="app-detail-card app-detail-card--full">
          <h3><MessageSquareText aria-hidden="true" size={15} /> Officer remarks</h3>
          {officerRemarks.length > 0 ? (
            <ul className="app-officer-remarks">
              {officerRemarks.map((remark, index) => (
                <li key={`${remark.at}-${index}`}>
                  <p>{remark.text}</p>
                  <time dateTime={remark.at}>{formatAppDate(remark.at)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="app-detail-subnote">No officer remarks are recorded for this application.</p>
          )}
        </section>
      </div>
    </section>
  );
}

export default ApplicationDetails;
