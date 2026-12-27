import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  FileUp,
  Filter,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  ACCEPTED_DOC_EXTENSIONS,
  DOCUMENT_TYPES,
  DOC_STATUS_LABELS,
  MAX_DOCUMENT_SIZE,
  VERIFICATION_STATUS_OPTIONS,
  VERIFICATION_STATUSES,
  formatBytes,
  formatDocDate,
  formatDocDateTime,
  getFileExtension,
  isAcceptedDocumentFile,
  isImageType,
} from '../../data/documentsDemoData.js';
import {
  deleteDocument,
  fetchDocumentBlobUrl,
  getCurrentVersion,
  getDocumentStats,
  replaceDocument,
  uploadDocument,
} from '../../services/documentService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap.js';
import { canModifyDocument } from '../../utils/documentPermissions.js';

const SORT_OPTIONS = [
  { value: 'date_desc', label: 'Upload date (newest)' },
  { value: 'date_asc', label: 'Upload date (oldest)' },
  { value: 'name_asc', label: 'Name (A-Z)' },
];

function statusTone(status) {
  switch (status) {
    case VERIFICATION_STATUSES.VERIFIED: return 'success';
    case VERIFICATION_STATUSES.PENDING: return 'warning';
    case VERIFICATION_STATUSES.REJECTED: return 'danger';
    case VERIFICATION_STATUSES.REQUIRES_CORRECTION: return 'correction';
    case VERIFICATION_STATUSES.EXPIRING_SOON: return 'orange';
    default: return 'neutral';
  }
}

function StatusPill({ status }) {
  return (
    <span className={`doc-status-pill doc-status-pill--${statusTone(status)}`} title="Verification status within BizFlow (not an official government verification)">
      <span className="doc-status-dot" aria-hidden="true" />
      {DOC_STATUS_LABELS[status] || 'Unknown'}
    </span>
  );
}

function SummaryCard({ icon: Icon, label, value, tone }) {
  return (
    <article className={`doc-summary-card doc-summary-card--${tone}`}>
      <span className="doc-summary-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="doc-summary-copy">
        <span className="doc-summary-label">{label}</span>
        <strong className="doc-summary-value">{value}</strong>
      </div>
    </article>
  );
}

function Modal({ title, children, onClose, wide = false }) {
  const dialogRef = useModalFocusTrap(true, onClose);

  return (
    <div className="doc-modal-overlay" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`doc-modal ${wide ? 'doc-modal--wide' : ''}`} ref={dialogRef} tabIndex={-1}>
        <div className="doc-modal-head">
          <h3>{title}</h3>
          <button type="button" className="doc-icon-btn" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
        </div>
        <div className="doc-modal-body">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, required, error, hint, children }) {
  return (
    <label className={`doc-field ${error ? 'has-error' : ''}`}>
      <span className="doc-label">{label} {required && <span className="req">*</span>}</span>
      {children}
      {hint && <span className="doc-hint">{hint}</span>}
      {error && <span className="doc-error">{error}</span>}
    </label>
  );
}

function Documents() {
  const { businesses = [], applications = [], documents = [], setDocuments, refreshData = async () => {} } = useOutletContext();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [businessFilter, setBusinessFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('date_desc');

  const [showUpload, setShowUpload] = useState(false);
  const [detailDocId, setDetailDocId] = useState(null);
  const [replaceDocId, setReplaceDocId] = useState(null);
  const [deleteDocId, setDeleteDocId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [previewTarget, setPreviewTarget] = useState(null); // { name, type, url, loading, error }
  const previewUrlRef = useRef('');

  // upload form
  const [uploadForm, setUploadForm] = useState({
    businessId: '',
    applicationId: '',
    documentType: 'Supporting Document',
    status: VERIFICATION_STATUSES.PENDING,
    notes: '',
  });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadFieldErrors, setUploadFieldErrors] = useState({});
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // replace form
  const [replaceFile, setReplaceFile] = useState(null);
  const [replaceError, setReplaceError] = useState('');
  const [replaceProgress, setReplaceProgress] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const replaceInputRef = useRef(null);
  const uploadInputRef = useRef(null);

  const stats = useMemo(() => getDocumentStats(documents), [documents]);

  useEffect(() => () => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = documents.filter((doc) => {
      if (typeFilter !== 'all' && doc.documentType !== typeFilter) return false;
      if (businessFilter !== 'all' && (doc.businessId || '') !== businessFilter) return false;
      if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
      if (q) {
        const hay = [doc.name, doc.documentType, doc.businessName, doc.applicationRef, doc.applicationId, DOC_STATUS_LABELS[doc.status]].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '');
      const da = new Date(a.uploadedAt || a.updatedAt || 0).getTime();
      const db = new Date(b.uploadedAt || b.updatedAt || 0).getTime();
      return sortBy === 'date_asc' ? da - db : db - da;
    });
    return list;
  }, [documents, query, typeFilter, businessFilter, statusFilter, sortBy]);

  const detailDoc = useMemo(() => documents.find((d) => d.id === detailDocId) || null, [documents, detailDocId]);
  const replaceDoc = useMemo(() => documents.find((d) => d.id === replaceDocId) || null, [documents, replaceDocId]);
  const deleteDoc = useMemo(() => documents.find((d) => d.id === deleteDocId) || null, [documents, deleteDocId]);

  const selectedBusinessApps = useMemo(() => {
    if (!uploadForm.businessId) return applications;
    return applications.filter((a) => a.businessId === uploadForm.businessId);
  }, [applications, uploadForm.businessId]);

  function resetUpload() {
    setUploadForm({ businessId: '', applicationId: '', documentType: 'Supporting Document', status: VERIFICATION_STATUSES.PENDING, notes: '' });
    setUploadFile(null);
    setUploadError('');
    setUploadFieldErrors({});
    setUploading(false);
    setUploadProgress(0);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  }

  function openUpload() {
    resetUpload();
    setShowUpload(true);
  }

  function closeUpload() {
    if (uploading) return;
    setShowUpload(false);
    resetUpload();
  }

  function onUploadFileChange(file) {
    setUploadError('');
    if (!file) { setUploadFile(null); return; }
    const check = isAcceptedDocumentFile(file);
    if (!check.ok) {
      setUploadFile(null);
      setUploadError(check.reason);
      return;
    }
    setUploadFile(file);
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    const errs = {};
    if (!uploadForm.businessId) errs.businessId = 'Select an associated business.';
    if (!uploadForm.documentType) errs.documentType = 'Select a document type.';
    if (!uploadFile) errs.file = 'Choose a file to upload.';
    setUploadFieldErrors(errs);
    if (Object.keys(errs).length > 0 || uploadError) return;

    setUploading(true);
    setUploadProgress(0);
    try {
      const record = await uploadDocument({
        file: uploadFile,
        businessId: uploadForm.businessId,
        applicationId: uploadForm.applicationId,
        documentType: uploadForm.documentType,
        notes: uploadForm.notes.trim(),
      });
      setDocuments((prev) => [record, ...prev]);
      setUploadProgress(100);
      setShowUpload(false);
      resetUpload();
      refreshData();
    } catch (error) {
      setUploadError(getApiErrorMessage(error, 'Unable to upload the document.'));
      setUploading(false);
      setUploadProgress(0);
    }
  }

  function openReplace(doc) {
    if (!canModifyDocument(doc)) return;
    setReplaceDocId(doc.id);
    setReplaceFile(null);
    setReplaceError('');
    setReplaceProgress(0);
    setReplacing(false);
  }
  function closeReplace() {
    if (replacing) return;
    setReplaceDocId(null);
    setReplaceFile(null);
    setReplaceError('');
    setReplaceProgress(0);
  }
  function onReplaceFileChange(file) {
    setReplaceError('');
    if (!file) { setReplaceFile(null); return; }
    const check = isAcceptedDocumentFile(file);
    if (!check.ok) { setReplaceFile(null); setReplaceError(check.reason); return; }
    setReplaceFile(file);
  }
  async function handleReplaceSubmit(e) {
    e.preventDefault();
    if (!replaceDoc || !canModifyDocument(replaceDoc)) return;
    if (!replaceFile) { setReplaceError('Choose a replacement file.'); return; }
    const check = isAcceptedDocumentFile(replaceFile);
    if (!check.ok) { setReplaceError(check.reason); return; }

    setReplacing(true);
    setReplaceProgress(0);
    try {
      const updated = await replaceDocument(replaceDoc.id, {
        file: replaceFile,
        note: 'Replacement uploaded by user',
      });
      setDocuments((prev) => prev.map((doc) => (doc.id === replaceDoc.id ? updated : doc)));
      setReplaceProgress(100);
      setReplacing(false);
      closeReplace();
      refreshData();
    } catch (error) {
      setReplaceError(getApiErrorMessage(error, 'Unable to replace the document.'));
      setReplacing(false);
      setReplaceProgress(0);
    }
  }

  async function confirmDelete() {
    if (!deleteDoc || !canModifyDocument(deleteDoc)) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteDocument(deleteDoc.id);
      setDocuments((prev) => prev.filter((doc) => doc.id !== deleteDoc.id));
      if (detailDocId === deleteDoc.id) setDetailDocId(null);
      setDeleteDocId(null);
      refreshData();
    } catch (error) {
      setDeleteError(getApiErrorMessage(error, 'Unable to delete the document.'));
    } finally {
      setDeleting(false);
    }
  }

  function releasePreviewUrl(url) {
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }

  function closePreview() {
    releasePreviewUrl(previewUrlRef.current);
    previewUrlRef.current = '';
    setPreviewTarget(null);
  }

  async function openPreviewForVersion(doc, version) {
    releasePreviewUrl(previewUrlRef.current);
    previewUrlRef.current = '';
    const ver = version || getCurrentVersion(doc);
    const baseTarget = { name: ver?.name || doc.name, type: ver?.type || doc.type };
    setPreviewTarget({ ...baseTarget, url: null, loading: true, error: '' });
    try {
      const url = await fetchDocumentBlobUrl(doc.id, ver?.id || null);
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

  function clearFilters() {
    setQuery('');
    setTypeFilter('all');
    setBusinessFilter('all');
    setStatusFilter('all');
    setSortBy('date_desc');
  }

  const hasActiveFilters = query.trim() || typeFilter !== 'all' || businessFilter !== 'all' || statusFilter !== 'all' || sortBy !== 'date_desc';

  return (
    <div className="doc-page">
      <div className="doc-page-header">
        <div>
          <span className="doc-eyebrow">DOCUMENT CENTER</span>
          <h2 className="doc-title">Documents</h2>
          <p className="doc-subtitle">Manage application documents, uploads, and verification status in one place.</p>
        </div>
        <button type="button" className="business-primary-button" onClick={openUpload}>
          <Plus size={16} aria-hidden="true" /> Upload document
        </button>
      </div>

      <div className="doc-demo-note" role="note">
        <ShieldAlert size={15} aria-hidden="true" />
        <span><strong>Verification status:</strong> Statuses reflect officer review within BizFlow. BizFlow does not verify or submit documents to government authorities.</span>
      </div>

      <section className="doc-summary-grid" aria-label="Document overview">
        <SummaryCard icon={FolderOpen} label="Total Documents" value={stats.total} tone="blue" />
        <SummaryCard icon={CheckCircle2} label="Verified" value={stats.verified} tone="green" />
        <SummaryCard icon={Clock3} label="Pending Verification" value={stats.pending} tone="amber" />
        <SummaryCard icon={AlertTriangle} label="Rejected" value={stats.rejected} tone="rose" />
        <SummaryCard icon={Calendar} label="Expiring Soon" value={stats.expiringSoon} tone="orange" />
      </section>

      <section className="doc-panel">
        <div className="doc-panel-head">
          <div>
            <h3 className="doc-panel-title">All documents</h3>
            <p className="doc-panel-sub">Search, filter, and manage your uploaded document records.</p>
          </div>
          {hasActiveFilters && (
            <button type="button" className="doc-link-btn" onClick={clearFilters}><RefreshCw size={13} /> Clear filters</button>
          )}
        </div>

        <div className="doc-toolbar">
          <label className="doc-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Search by document name..." value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search documents by name" />
          </label>
          <label className="doc-filter">
            <Filter size={14} aria-hidden="true" />
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by document type">
              <option value="all">All types</option>
              {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="doc-filter">
            <select value={businessFilter} onChange={(e) => setBusinessFilter(e.target.value)} aria-label="Filter by business">
              <option value="all">All businesses</option>
              {businesses.map((b) => <option key={b.id} value={b.id}>{b.businessName}</option>)}
            </select>
          </label>
          <label className="doc-filter">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by verification status">
              <option value="all">All statuses</option>
              {VERIFICATION_STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="doc-filter doc-filter--sort">
            <ArrowUpDown size={14} aria-hidden="true" />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort documents">
              {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </div>

        <div className="doc-table-meta">
          <span>{filtered.length} {filtered.length === 1 ? 'document' : 'documents'}</span>
          <span className="doc-table-meta-note">Statuses reflect officer review.</span>
        </div>

        {filtered.length === 0 ? (
          <div className="doc-empty">
            <span className="doc-empty-icon" aria-hidden="true"><FileText size={26} /></span>
            <h4>{documents.length === 0 ? 'No documents yet' : 'No matching documents'}</h4>
            <p>{documents.length === 0
              ? 'Upload your first document to start organizing your business records.'
              : 'Try adjusting your search or filters to find what you are looking for.'}</p>
            {documents.length === 0 ? (
              <button type="button" className="business-primary-button" onClick={openUpload}><Plus size={15} /> Upload document</button>
            ) : (
              <button type="button" className="business-secondary-button" onClick={clearFilters}>Clear filters</button>
            )}
          </div>
        ) : (
          <div className="doc-table-wrap">
            <table className="doc-table">
              <thead>
                <tr>
                  <th>Document name</th>
                  <th>Type</th>
                  <th>Associated business</th>
                  <th>Related application</th>
                  <th>Upload date</th>
                  <th>Verification status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((doc) => {
                  const verCount = doc.versions?.length || 1;
                  const editable = canModifyDocument(doc);
                  const lockTitle = editable ? null : 'Locked while the linked application is submitted or finalised';
                  return (
                    <tr key={doc.id}>
                      <td>
                        <div className="doc-name-cell">
                          <span className="doc-file-badge" aria-hidden="true">{getFileExtension(doc.name).replace('.', '').toUpperCase() || 'FILE'}</span>
                          <div className="doc-name-copy">
                            <button type="button" className="doc-name-link" onClick={() => setDetailDocId(doc.id)} title={doc.name}>{doc.name}</button>
                            <span className="doc-name-meta">{formatBytes(doc.size)}{verCount > 1 ? ` • v${verCount}` : ''}</span>
                          </div>
                        </div>
                      </td>
                      <td>{doc.documentType || '-'}</td>
                      <td>{doc.businessName || '-'}</td>
                      <td>{doc.applicationRef || doc.applicationId || <span className="doc-muted">Not linked</span>}</td>
                      <td>{formatDocDate(doc.uploadedAt)}</td>
                      <td><StatusPill status={doc.status} /></td>
                      <td>
                        <div className="doc-actions">
                          <button type="button" className="doc-action-btn" onClick={() => setDetailDocId(doc.id)} aria-label={`View ${doc.name}`} title="View details"><Eye size={15} /></button>
                          <button type="button" className="doc-action-btn" onClick={() => openReplace(doc)} aria-label={`Replace ${doc.name}`} disabled={!editable} title={lockTitle || 'Replace (new version)'}><RefreshCw size={15} /></button>
                          <button type="button" className="doc-action-btn doc-action-btn--danger" onClick={() => setDeleteDocId(doc.id)} aria-label={`Delete ${doc.name}`} disabled={!editable} title={lockTitle || 'Delete'}><Trash2 size={15} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {/* Upload modal */}
      {showUpload && (
        <Modal title="Upload document" onClose={closeUpload}>
          <form className="doc-form" onSubmit={handleUploadSubmit}>
            <p className="doc-form-note">Upload a document for your business. PDF, JPG, JPEG and PNG files up to 5 MB are accepted.</p>

            <Field label="Associated business" required error={uploadFieldErrors.businessId}>
              <select value={uploadForm.businessId} onChange={(e) => setUploadForm((f) => ({ ...f, businessId: e.target.value, applicationId: '' }))} disabled={uploading}>
                <option value="">Select a business</option>
                {businesses.map((b) => <option key={b.id} value={b.id}>{b.businessName}</option>)}
              </select>
            </Field>

            <Field label="Related application (optional)" hint="Link this document to an application record.">
              <select value={uploadForm.applicationId} onChange={(e) => setUploadForm((f) => ({ ...f, applicationId: e.target.value }))} disabled={uploading}>
                <option value="">Not linked</option>
                {selectedBusinessApps.map((a) => <option key={a.id} value={a.id}>{a.id} — {a.approvalName || 'Application'}</option>)}
              </select>
            </Field>

            <div className="doc-form-grid">
              <Field label="Document type" required error={uploadFieldErrors.documentType}>
                <select value={uploadForm.documentType} onChange={(e) => setUploadForm((f) => ({ ...f, documentType: e.target.value }))} disabled={uploading}>
                  {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
            </div>
            <p className="doc-form-note">New uploads start as Pending verification until an officer reviews them.</p>

            <Field label="File" required error={uploadFieldErrors.file || uploadError} hint={`Accepted: PDF, JPG, JPEG, PNG. Max size: ${formatBytes(MAX_DOCUMENT_SIZE)}.`}>
              <div className="doc-upload-drop">
                <input ref={uploadInputRef} type="file" accept={ACCEPTED_DOC_EXTENSIONS.join(',')} onChange={(e) => { onUploadFileChange(e.target.files?.[0] || null); }} disabled={uploading} />
                <span className="doc-upload-drop-icon" aria-hidden="true"><UploadCloud size={20} /></span>
                <span className="doc-upload-drop-copy">
                  <strong>{uploadFile ? 'Change file' : 'Choose a file'}</strong>
                  <small>{uploadFile ? `${uploadFile.name} (${formatBytes(uploadFile.size)})` : 'PDF, JPG, JPEG, PNG up to 5 MB'}</small>
                </span>
              </div>
            </Field>

            <Field label="Notes (optional)">
              <textarea rows={3} value={uploadForm.notes} onChange={(e) => setUploadForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Add a short note for this document" disabled={uploading} />
            </Field>

            {uploading && (
              <div className="doc-progress" aria-live="polite">
                <div className="doc-progress-head"><span>Uploading document...</span><strong>{uploadProgress}%</strong></div>
                <div className="doc-progress-track"><div className="doc-progress-bar" style={{ width: `${uploadProgress}%` }} /></div>
              </div>
            )}

            <div className="doc-form-actions">
              <button type="button" className="business-secondary-button" onClick={closeUpload} disabled={uploading}>Cancel</button>
              <button type="submit" className="business-primary-button" disabled={uploading}>
                <FileUp size={15} /> {uploading ? 'Uploading...' : 'Upload document'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Replace modal */}
      {replaceDoc && (
        <Modal title="Replace document (new version)" onClose={closeReplace}>
          <form className="doc-form" onSubmit={handleReplaceSubmit}>
            <div className="doc-replace-target">
              <span className="doc-file-badge" aria-hidden="true">{getFileExtension(replaceDoc.name).replace('.', '').toUpperCase() || 'FILE'}</span>
              <div>
                <strong>{replaceDoc.name}</strong>
                <p>Current version: v{replaceDoc.versions?.length || 1} • {formatBytes(replaceDoc.size)} • Uploaded {formatDocDate(replaceDoc.uploadedAt)}</p>
              </div>
            </div>
            <p className="doc-form-note">Uploading a replacement adds a new version and sets the status to <strong>Pending verification</strong>.</p>

            <Field label="Replacement file" required error={replaceError} hint={`Accepted: PDF, JPG, JPEG, PNG. Max size: ${formatBytes(MAX_DOCUMENT_SIZE)}.`}>
              <div className="doc-upload-drop">
                <input ref={replaceInputRef} type="file" accept={ACCEPTED_DOC_EXTENSIONS.join(',')} onChange={(e) => onReplaceFileChange(e.target.files?.[0] || null)} disabled={replacing} />
                <span className="doc-upload-drop-icon" aria-hidden="true"><UploadCloud size={20} /></span>
                <span className="doc-upload-drop-copy">
                  <strong>{replaceFile ? 'Change file' : 'Choose replacement file'}</strong>
                  <small>{replaceFile ? `${replaceFile.name} (${formatBytes(replaceFile.size)})` : 'The previous version stays in version history'}</small>
                </span>
              </div>
            </Field>

            {replacing && (
              <div className="doc-progress" aria-live="polite">
                <div className="doc-progress-head"><span>Uploading replacement...</span><strong>{replaceProgress}%</strong></div>
                <div className="doc-progress-track"><div className="doc-progress-bar" style={{ width: `${replaceProgress}%` }} /></div>
              </div>
            )}

            <div className="doc-form-actions">
              <button type="button" className="business-secondary-button" onClick={closeReplace} disabled={replacing}>Cancel</button>
              <button type="submit" className="business-primary-button" disabled={replacing}><RefreshCw size={15} /> {replacing ? 'Replacing...' : 'Replace document'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Delete confirm */}
      {deleteDoc && (
        <Modal title="Delete document" onClose={() => setDeleteDocId(null)}>
          <div className="doc-confirm">
            <div className="doc-confirm-icon" aria-hidden="true"><Trash2 size={22} /></div>
            <p className="doc-confirm-title">Delete this document record?</p>
            <p className="doc-confirm-copy">
              <strong>{deleteDoc.name}</strong> will be permanently removed from this workspace. This action cannot be undone.
            </p>
            {deleteError && <p className="field-error" role="alert">{deleteError}</p>}
            <div className="doc-form-actions">
              <button type="button" className="business-secondary-button" onClick={() => { setDeleteError(''); setDeleteDocId(null); }} disabled={deleting}>Cancel</button>
              <button type="button" className="doc-danger-btn" disabled={deleting} onClick={confirmDelete}><Trash2 size={15} /> {deleting ? 'Deleting…' : 'Delete document'}</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Details modal */}
      {detailDoc && (
        <Modal title="Document details" onClose={() => setDetailDocId(null)} wide>
          <div className="doc-detail">
            <div className="doc-detail-top">
              <div className="doc-detail-file">
                <span className="doc-file-badge doc-file-badge--lg" aria-hidden="true">{getFileExtension(detailDoc.name).replace('.', '').toUpperCase() || 'FILE'}</span>
                <div>
                  <h4 className="doc-detail-name">{detailDoc.name}</h4>
                  <p className="doc-detail-sub">{detailDoc.documentType} • {formatBytes(detailDoc.size)}</p>
                </div>
              </div>
              <StatusPill status={detailDoc.status} />
            </div>

            <div className="doc-detail-grid">
              <div className="doc-detail-item"><span>Associated business</span><strong>{detailDoc.businessName || '-'}</strong></div>
              <div className="doc-detail-item"><span>Related application</span><strong>{detailDoc.applicationRef || detailDoc.applicationId || 'Not linked'}</strong></div>
              <div className="doc-detail-item"><span>Upload date</span><strong>{formatDocDateTime(detailDoc.uploadedAt)}</strong></div>
              <div className="doc-detail-item"><span>Last updated</span><strong>{formatDocDateTime(detailDoc.updatedAt || detailDoc.uploadedAt)}</strong></div>
              <div className="doc-detail-item"><span>Source</span><strong>{detailDoc.source === 'application' ? 'Application upload' : detailDoc.source === 'seed' ? 'Seed record' : 'Manual upload'}</strong></div>
              <div className="doc-detail-item"><span>Versions</span><strong>{detailDoc.versions?.length || 1}</strong></div>
            </div>

            {detailDoc.notes && (
              <div className="doc-detail-note">
                <span className="doc-detail-note-label">Notes</span>
                <p>{detailDoc.notes}</p>
              </div>
            )}
            {detailDoc.reviewRemark && (
              <div className="doc-detail-note doc-detail-review-remark">
                <span className="doc-detail-note-label">Review feedback</span>
                <p>{detailDoc.reviewRemark}</p>
              </div>
            )}

            <div className="doc-detail-section">
              <div className="doc-detail-section-head">
                <h5>Version history</h5>
                <span className="doc-muted">Latest version is used for preview/actions</span>
              </div>
              <div className="doc-version-list">
                {(detailDoc.versions || []).slice().reverse().map((version, idx, arr) => {
                  const isCurrent = version.id === detailDoc.currentVersionId || (idx === 0 && !detailDoc.currentVersionId);
                  return (
                    <div className={`doc-version ${isCurrent ? 'is-current' : ''}`} key={version.id || `${version.name}-${version.uploadedAt}`}>
                      <div className="doc-version-main">
                        <div className="doc-version-title">
                          <strong>v{version.versionNo || (arr.length - idx)}</strong>
                          {isCurrent && <span className="doc-current-badge">Current</span>}
                        </div>
                        <p className="doc-version-name" title={version.name}>{version.name}</p>
                        <p className="doc-version-meta">{formatBytes(version.size)} • {formatDocDateTime(version.uploadedAt)}{version.note ? ` • ${version.note}` : ''}</p>
                      </div>
                      <button type="button" className="doc-action-btn" onClick={() => openPreviewForVersion(detailDoc, version)} aria-label={`Preview version ${version.versionNo || ''}`} title="Preview">
                        <Eye size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {!canModifyDocument(detailDoc) && (
              <p className="doc-form-note">This document is linked to a submitted or finalised application and can no longer be replaced or deleted here.</p>
            )}
            <div className="doc-detail-actions">
              <button type="button" className="business-secondary-button" onClick={() => openPreviewForVersion(detailDoc, getCurrentVersion(detailDoc))}><Eye size={15} /> Preview current</button>
              <button type="button" className="business-secondary-button" disabled={!canModifyDocument(detailDoc)} onClick={() => { setDetailDocId(null); openReplace(detailDoc); }}><RefreshCw size={15} /> Replace</button>
              <button type="button" className="doc-danger-btn doc-danger-btn--ghost" disabled={!canModifyDocument(detailDoc)} onClick={() => { setDetailDocId(null); setDeleteDocId(detailDoc.id); }}><Trash2 size={15} /> Delete</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Preview modal */}
      {previewTarget && (
        <Modal title="Document preview" onClose={closePreview} wide>
          <div className="doc-preview">
            <div className="doc-preview-head">
              <strong>{previewTarget.name}</strong>
              <span className="doc-muted">{getFileExtension(previewTarget.name).replace('.', '').toUpperCase() || 'FILE'}</span>
            </div>
            {previewTarget.loading ? (
              <div className="doc-preview-unavailable">
                <h4>Loading preview…</h4>
                <p>Fetching the secure document preview from the server.</p>
              </div>
            ) : previewTarget.url ? (
              isImageType(previewTarget.type, previewTarget.name) ? (
                <div className="doc-preview-image-wrap">
                  <img src={previewTarget.url} alt={previewTarget.name} className="doc-preview-image" />
                </div>
              ) : (
                <iframe title={previewTarget.name} src={previewTarget.url} className="doc-preview-frame" />
              )
            ) : (
              <div className="doc-preview-unavailable">
                <span className="doc-empty-icon" aria-hidden="true"><FileText size={26} /></span>
                <h4>Preview not available</h4>
                <p>{previewTarget.error || 'No preview could be loaded for this document.'}</p>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

export default Documents;
