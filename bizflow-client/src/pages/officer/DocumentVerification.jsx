import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleX, FileCheck2, FileText, RotateCw, Search } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import Modal from '../../components/common/Modal.jsx';
import { formatAppDate } from '../../data/applicationsDemoData.js';
import { DOC_STATUS_LABELS, VERIFICATION_STATUSES, isImageType } from '../../data/documentsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import { getOfficerIdentity, getOfficerWorkload } from '../../services/officerReviewService.js';
import { fetchDocumentBlobUrl, verifyDocument } from '../../services/documentService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';

const VERIFICATION_ACTIONS = [
  { status: VERIFICATION_STATUSES.VERIFIED, label: 'Verified', icon: CheckCircle2 },
  { status: VERIFICATION_STATUSES.REQUIRES_CORRECTION, label: 'Requires correction', icon: RotateCw },
  { status: VERIFICATION_STATUSES.REJECTED, label: 'Rejected', icon: CircleX },
];

function DocumentVerification() {
  const {
    applications = [],
    documents = [],
    setApplications = () => {},
    setDocuments = () => {},
    searchTerm = '',
  } = useOutletContext();
  const { user } = useAuth();
  const officer = getOfficerIdentity(user);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [localSearch, setLocalSearch] = useState('');
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const workload = useMemo(() => getOfficerWorkload(applications, officer.id), [applications, officer.id]);
  const workloadIds = new Set(workload.map(({ id }) => id));
  const applicationById = new Map(applications.map((application) => [application.id, application]));
  const visibleDocuments = documents.filter((document) => (
    document.applicationId && workloadIds.has(document.applicationId)
  ));
  const documentTypes = [...new Set(visibleDocuments.map(({ documentType }) => documentType).filter(Boolean))].sort();
  const rows = visibleDocuments
    .filter((document) => statusFilter === 'all' || document.status === statusFilter)
    .filter((document) => typeFilter === 'all' || document.documentType === typeFilter)
    .filter((document) => matchesSearchTerms([
      document.name,
      document.businessName,
      document.applicationId,
      document.documentType,
    ], searchTerm, localSearch))
    .sort((left, right) => Date.parse(right.uploadedAt || 0) - Date.parse(left.uploadedAt || 0));
  const pendingCount = visibleDocuments.filter(({ status }) => status === VERIFICATION_STATUSES.PENDING).length;
  const reviewedCount = visibleDocuments.filter(({ status }) => [
    VERIFICATION_STATUSES.VERIFIED,
    VERIFICATION_STATUSES.REJECTED,
    VERIFICATION_STATUSES.REQUIRES_CORRECTION,
  ].includes(status)).length;

  async function applyVerification() {
    if (!confirmation) return;
    const { document, status } = confirmation;
    const labels = {
      [VERIFICATION_STATUSES.VERIFIED]: 'verified',
      [VERIFICATION_STATUSES.REJECTED]: 'rejected',
      [VERIFICATION_STATUSES.REQUIRES_CORRECTION]: 'marked as requiring correction',
    };

    try {
      const result = await verifyDocument(document.id, { status });
      if (result.application) {
        setApplications((current) => current.map((record) => (
          record.applicationId === result.application.applicationId ? result.application : record
        )));
      }
      if (result.document) {
        setDocuments((current) => current.map((record) => (
          record.id === result.document.id ? result.document : record
        )));
      }
      setNotice(`${document.name} ${labels[status]}.`);
      setErrorNotice('');
    } catch (error) {
      setErrorNotice(getApiErrorMessage(error, 'Unable to update the document verification status.'));
    } finally {
      setConfirmation(null);
    }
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
    setPreviewLoading(true);
    fetchDocumentBlobUrl(selectedDocument.id)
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

  const previewIsImage = selectedDocument
    ? isImageType(selectedDocument.type, selectedDocument.name)
    : false;

  return (
    <section aria-labelledby="officer-documents-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">APPLICATION SUPPORT</span>
          <h2 id="officer-documents-title">Document Verification</h2>
          <p>Review uploaded files from the same document records used by business owners.</p>
        </div>
        <span className="officer-demo-pill">OFFICER REVIEW</span>
      </header>

      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <FileCheck2 aria-hidden="true" size={17} />
        <p>Verification changes update the shared application record and are visible to the business owner and admin.</p>
      </div>
      {notice && <p aria-live="polite" className="officer-success-notice" role="status">{notice}</p>}
      {errorNotice && <p className="officer-storage-warning" role="alert">{errorNotice}</p>}

      <div className="officer-summary-grid officer-module-summary">
        <article className="officer-stat-card"><span>Visible documents</span><strong>{visibleDocuments.length}</strong><small>Assigned application records</small></article>
        <article className="officer-stat-card"><span>Pending verification</span><strong>{pendingCount}</strong><small>Awaiting an officer action</small></article>
        <article className="officer-stat-card"><span>Reviewed</span><strong>{reviewedCount}</strong><small>Verified, rejected or corrected</small></article>
        <article className="officer-stat-card"><span>Filtered results</span><strong>{rows.length}</strong><small>Current view</small></article>
      </div>

      <section aria-label="Document filters" className="officer-filter-panel">
        <label className="officer-module-search">
          <Search aria-hidden="true" size={17} />
          <span className="officer-sr-only">Search documents</span>
          <input onChange={(event) => setLocalSearch(event.target.value)} placeholder="Search file, business or application" value={localSearch} />
        </label>
        <label><span>Verification status</span><select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
          <option value="all">All statuses</option>
          {Object.entries(DOC_STATUS_LABELS).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></label>
        <label><span>Document type</span><select onChange={(event) => setTypeFilter(event.target.value)} value={typeFilter}>
          <option value="all">All document types</option>
          {documentTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </select></label>
        <span className="officer-result-count">{rows.length} documents</span>
      </section>

      {rows.length === 0 ? (
        <div className="officer-empty-state officer-empty-panel">
          <FileText aria-hidden="true" size={26} />
          <strong>{visibleDocuments.length ? 'No matching documents' : 'No submitted documents to verify'}</strong>
          <span>{visibleDocuments.length ? 'Try another search term or filter.' : 'Documents linked to assigned applications will appear here.'}</span>
        </div>
      ) : (
        <div className="officer-table-panel">
          <div className="officer-table-scroll">
            <table className="officer-table">
              <thead><tr><th>Document</th><th>Business / application</th><th>Type</th><th>Uploaded</th><th>Status</th><th>Preview</th><th>Verification action</th></tr></thead>
              <tbody>{rows.map((document) => {
                const review = applicationById.get(document.applicationId)?.documentReviews?.[document.id];
                const status = document.status || review?.status || VERIFICATION_STATUSES.PENDING;
                return (
                  <tr key={document.id}>
                    <td><strong>{document.name}</strong><span className="officer-table-subtext">{document.id}</span></td>
                    <td><strong>{document.businessName || 'Business not recorded'}</strong><span className="officer-table-subtext">{document.applicationId || 'No linked application'}</span></td>
                    <td>{document.documentType || 'Supporting document'}</td>
                    <td>{formatAppDate(document.uploadedAt)}</td>
                    <td><span className={`officer-document-status officer-document-status--${status}`}>{DOC_STATUS_LABELS[status] || 'Unknown'}</span></td>
                    <td><button className="officer-secondary-button" onClick={() => setSelectedDocument(document)} type="button">Preview</button></td>
                    <td><div className="officer-verification-actions">
                      {VERIFICATION_ACTIONS.map(({ icon: Icon, label, status: nextStatus }) => (
                        <button
                          aria-label={`${label} ${document.name}`}
                          className={`officer-document-action officer-document-action--${nextStatus.replace(/_/g, '-')}`}
                          key={nextStatus}
                          onClick={() => setConfirmation({ document, status: nextStatus })}
                          type="button"
                        ><Icon aria-hidden="true" size={15} />{label}</button>
                      ))}
                    </div></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={Boolean(selectedDocument)} onClose={() => setSelectedDocument(null)} title={selectedDocument?.name || 'Document preview'}>
        {selectedDocument && (
          <div className="officer-preview-dialog">
            {previewLoading ? (
              <div className="officer-preview-unavailable"><FileText aria-hidden="true" size={24} /><strong>Loading preview…</strong></div>
            ) : previewUrl ? (
              previewIsImage
                ? <img alt={`Preview of ${selectedDocument.name}`} src={previewUrl} />
                : <iframe title={`Preview of ${selectedDocument.name}`} src={previewUrl} />
            ) : <div className="officer-preview-unavailable"><FileText aria-hidden="true" size={24} /><strong>Preview is not available</strong><span>{previewError || 'The file could not be loaded. It may no longer be stored on the server.'}</span></div>}
            <p>{selectedDocument.businessName || 'Business not recorded'} · {selectedDocument.applicationId || 'Unlinked document'}</p>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(confirmation)}
        onClose={() => setConfirmation(null)}
        title={`Confirm ${confirmation ? DOC_STATUS_LABELS[confirmation.status]?.toLowerCase() : 'document action'}`}
      >
        {confirmation && (
          <div className="officer-confirm-form">
            <p>Update <strong>{confirmation.document.name}</strong> to <strong>{DOC_STATUS_LABELS[confirmation.status]}</strong>? This change is recorded in the application timeline and audit log.</p>
            <div className="officer-confirm-actions">
              <button className="officer-secondary-button" onClick={() => setConfirmation(null)} type="button">Cancel</button>
              <button className="officer-primary-button" onClick={applyVerification} type="button">Confirm status</button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default DocumentVerification;
