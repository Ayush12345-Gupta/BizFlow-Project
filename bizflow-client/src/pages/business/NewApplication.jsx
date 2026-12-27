import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  FileText,
  FileUp,
  Info,
  Paperclip,
  Save,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserRound,
  X,
} from 'lucide-react';
import {
  APPLICANT_ID_TYPES,
  APPLICATION_DRAFT_STATUSES,
  APPLICATION_STATUSES,
  APPLICATION_STEPS,
  PURPOSE_OPTIONS,
  createInitialApplicationData,
  formatAppDate,
  getApprovalFormFields,
  getDocumentSlotsForApproval,
  COMMON_FORM_FIELD_IDS,
  APPLICANT_FIELD_IDS,
  META_FIELD_IDS,
} from '../../data/applicationsDemoData.js';
import { useAuth } from '../../hooks/useAuth.js';
import {
  createApplication,
  getApplication,
  submitApplication,
  updateApplication,
  uploadApplicationDocuments,
} from '../../services/applicationService.js';
import { getApproval } from '../../services/approvalService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { deleteDocument } from '../../services/documentService.js';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
];
const ACCEPTED_EXT = '.pdf,.jpg,.jpeg,.png';

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isPreviewable(file) {
  return file?.type?.startsWith('image/') || file?.type === 'application/pdf';
}

function makeFileRecord(file) {
  return {
    id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    size: file.size,
    type: file.type,
    url: URL.createObjectURL(file),
    file,
  };
}

function inferDocumentType(label = '') {
  const normalized = label.toLowerCase();
  if (normalized.includes('identity') || normalized.includes('pan') || normalized.includes('aadhaar')) return 'Identity Proof';
  if (normalized.includes('address') || normalized.includes('occupancy')) return 'Address Proof';
  if (normalized.includes('registration') || normalized.includes('incorporation')) return 'Business Registration';
  if (normalized.includes('tax')) return 'Tax Document';
  if (normalized.includes('plan') || normalized.includes('layout') || normalized.includes('process')) return 'Premises Document';
  if (normalized.includes('licen') || normalized.includes('permit') || normalized.includes('consent')) return 'Licence / Permit';
  return 'Supporting Document';
}

function mapDraftDocuments(documentsBySlot = {}) {
  const mapped = {};
  Object.entries(documentsBySlot).forEach(([slotId, files]) => {
    mapped[slotId] = (Array.isArray(files) ? files : []).map((file) => ({
      id: file.id || file.docId || `doc-${Math.random().toString(36).slice(2, 8)}`,
      docId: file.docId || file.id,
      name: file.name,
      size: file.size,
      type: file.type,
      status: file.status,
      uploaded: true,
      url: null,
    }));
  });
  return mapped;
}

function buildDataFromDraft(draft, user) {
  const base = createInitialApplicationData();
  const formValues = draft.formValues || {};
  return {
    ...base,
    ...formValues,
    businessId: draft.businessId || formValues.businessId || '',
    approvalId: draft.approvalId || formValues.approvalId || '',
    applicantFullName: draft.applicantFullName || formValues.applicantFullName || user?.name || '',
    applicantEmail: draft.applicantEmail || formValues.applicantEmail || user?.email || '',
    applicantPhone: draft.applicantPhone || formValues.applicantPhone || '',
    applicantDesignation: draft.applicantDesignation || formValues.applicantDesignation || '',
    applicantIdType: draft.applicantIdType || formValues.applicantIdType || '',
    applicantIdNumber: draft.applicantIdNumber || formValues.applicantIdNumber || '',
    correspondenceAddress: draft.correspondenceAddress || formValues.correspondenceAddress || '',
  };
}

function NewApplication() {
  const {
    businesses = [],
    applications = [],
    approvals = [],
    applicationStorageError = '',
    refreshData = async () => {},
  } = useOutletContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const preBusiness = searchParams.get('business') || '';
  const preApproval = searchParams.get('approval') || '';
  const renewalRecordId = searchParams.get('compliance') || '';
  const isRenewalRequest = searchParams.get('purpose') === 'renewal';
  const requestedDraftId = searchParams.get('draft') || '';
  const contextDraft = applications.find(
    (application) => application.id === requestedDraftId && application.status === APPLICATION_STATUSES.DRAFT,
  );
  const [fetchedDraft, setFetchedDraft] = useState(null);
  const draftToContinue = contextDraft || (fetchedDraft?.id === requestedDraftId ? fetchedDraft : null);
  const [deactivatedRenewalApproval, setDeactivatedRenewalApproval] = useState(null);
  const approvalCatalogue = useMemo(() => {
    if (
      deactivatedRenewalApproval
      && !approvals.some((item) => item.id === deactivatedRenewalApproval.id)
    ) {
      return [...approvals, deactivatedRenewalApproval];
    }
    return approvals;
  }, [approvals, deactivatedRenewalApproval]);

  const [step, setStep] = useState(0);
  const [data, setData] = useState(() => {
    const base = createInitialApplicationData();
    if (draftToContinue) {
      return buildDataFromDraft(draftToContinue, user);
    }

    return {
      ...base,
      businessId: businesses.some((b) => b.id === preBusiness) ? preBusiness : (businesses[0]?.id || ''),
      approvalId: approvalCatalogue.some((a) => a.id === preApproval) ? preApproval : '',
      applicationPurpose: isRenewalRequest ? PURPOSE_OPTIONS[1] : '',
      applicantFullName: user?.name || '',
      applicantEmail: user?.email || '',
    };
  });
  const [docs, setDocs] = useState(() => mapDraftDocuments(draftToContinue?.documents || {}));
  const [activeDraftId, setActiveDraftId] = useState(draftToContinue?.applicationId || '');
  const [errors, setErrors] = useState({});
  const [docErrors, setDocErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const topRef = useRef(null);
  const initialApprovalIdRef = useRef(data?.approvalId || '');
  const previewDialogRef = useModalFocusTrap(Boolean(previewFile), () => setPreviewFile(null));

  useEffect(() => {
    if (!requestedDraftId || contextDraft) return undefined;
    let active = true;
    getApplication(requestedDraftId)
      .then((record) => {
        if (!active) return;
        if (!record || record.status !== APPLICATION_STATUSES.DRAFT) {
          setNotice('The selected draft could not be loaded. You can start a new application instead.');
          return;
        }
        setFetchedDraft(record);
        setData(buildDataFromDraft(record, user));
        setDocs(mapDraftDocuments(record.documents || {}));
        setActiveDraftId(record.applicationId || '');
        initialApprovalIdRef.current = record.approvalId || '';
      })
      .catch(() => {
        if (active) setNotice('The selected draft could not be loaded. You can start a new application instead.');
      });
    return () => { active = false; };
  }, [requestedDraftId, contextDraft, user]);

  const selectedBusiness = businesses.find((b) => b.id === data.businessId) || null;
  const selectedApproval = approvalCatalogue.find((a) => a.id === data.approvalId) || null;

  const availableApprovals = useMemo(() => {
    if (!selectedBusiness) return approvalCatalogue;
    const matching = approvalCatalogue.filter((a) => a.categories.includes(selectedBusiness.category));
    return matching;
  }, [approvalCatalogue, selectedBusiness]);

  const approvalFields = useMemo(
    () => getApprovalFormFields(selectedApproval, selectedBusiness?.category),
    [selectedApproval, selectedBusiness?.category],
  );
  const docSlots = useMemo(() => getDocumentSlotsForApproval(selectedApproval), [selectedApproval]);

  useEffect(() => {
    let active = true;
    const targetApprovalId = preApproval || draftToContinue?.approvalId || '';
    const targetComplianceId = renewalRecordId || draftToContinue?.complianceRecordId || '';
    if (
      (!isRenewalRequest && !draftToContinue)
      || !targetApprovalId
      || !targetComplianceId
      || approvals.some((item) => item.id === targetApprovalId)
    ) {
      return undefined;
    }
    getApproval(targetApprovalId, { complianceRecordId: targetComplianceId })
      .then((approval) => {
        if (!active || !approval) return;
        setDeactivatedRenewalApproval(approval);
        setData((current) => (
          current.approvalId ? current : { ...current, approvalId: approval.id }
        ));
      })
      .catch(() => {
        if (active) setNotice('The approval linked to this compliance record is not available for renewal.');
      });
    return () => { active = false; };
  }, [approvals, draftToContinue, isRenewalRequest, preApproval, renewalRecordId]);

  const isDeactivatedRenewal = Boolean(selectedApproval && selectedApproval.status === 'inactive');

  useEffect(() => {
    // When business changes, clear approval if it no longer makes sense (keep if still in list)
    if (data.approvalId && !availableApprovals.some((a) => a.id === data.approvalId)) {
      if (deactivatedRenewalApproval && data.approvalId === deactivatedRenewalApproval.id) return;
      setData((d) => ({ ...d, approvalId: '' }));
    }
  }, [availableApprovals, data.approvalId, deactivatedRenewalApproval]);

  useEffect(() => {
    // prune docs that no longer belong to current slots
    setDocs((prev) => {
      const allowed = new Set(docSlots.map((s) => s.id));
      const next = {};
      Object.keys(prev).forEach((k) => { if (allowed.has(k)) next[k] = prev[k]; });
      return next;
    });
    setDocErrors({});
  }, [selectedApproval?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    // revoke object URLs on unmount
    Object.values(docs).flat().forEach((f) => f?.url && URL.revokeObjectURL(f.url));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // When the user switches to a different approval, clear field values that
    // belonged to the previous approval so they cannot leak into the new one.
    if (initialApprovalIdRef.current === data.approvalId) {
      initialApprovalIdRef.current = data.approvalId;
      return;
    }
    const validIds = new Set([
      ...COMMON_FORM_FIELD_IDS,
      ...APPLICANT_FIELD_IDS,
      ...META_FIELD_IDS,
      ...approvalFields.map((field) => field.id),
    ]);
    setData((d) => {
      const next = {};
      for (const [key, value] of Object.entries(d)) {
        if (validIds.has(key)) next[key] = value;
      }
      return next;
    });
    setErrors({});
  }, [data.approvalId, approvalFields]); // eslint-disable-line react-hooks/exhaustive-deps

  function scrollTop() {
    if (topRef.current) topRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function update(field, value) {
    setData((d) => ({ ...d, [field]: value }));
    setErrors((e) => { if (!e[field]) return e; const n = { ...e }; delete n[field]; return n; });
  }

  function validateStep(currentStep) {
    const next = {};
    if (currentStep === 0) {
      if (!data.businessId) next.businessId = 'Select a business to continue.';
      if (!data.approvalId) next.approvalId = 'Select an approval to continue.';
      approvalFields.forEach((field) => {
        const val = (data[field.id] || '').toString().trim();
        if (field.required && !val) next[field.id] = `${field.label} is required.`;
        if (field.type === 'textarea' && val && val.length < 15) next[field.id] = 'Please add a bit more detail (at least 15 characters).';
      });
    }
    if (currentStep === 1) {
      if (!data.applicantFullName.trim()) next.applicantFullName = 'Full name is required.';
      if (!data.applicantEmail.trim()) next.applicantEmail = 'Email address is required.';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.applicantEmail)) next.applicantEmail = 'Enter a valid email address.';
      if (!data.applicantPhone.trim()) next.applicantPhone = 'Phone number is required.';
      else if (!/^[0-9+()\-\s]{8,15}$/.test(data.applicantPhone.trim())) next.applicantPhone = 'Enter a valid phone number.';
      if (!data.applicantDesignation.trim()) next.applicantDesignation = 'Designation / role is required.';
      if (!data.applicantIdType) next.applicantIdType = 'Select an ID type.';
      if (!data.applicantIdNumber.trim()) next.applicantIdNumber = 'ID number is required.';
      else if (data.applicantIdNumber.trim().length < 4) next.applicantIdNumber = 'Enter a valid ID number.';
      if (!data.correspondenceAddress.trim()) next.correspondenceAddress = 'Correspondence address is required.';
      else if (data.correspondenceAddress.trim().length < 10) next.correspondenceAddress = 'Please enter a complete address.';
    }
    if (currentStep === 2) {
      docSlots.forEach((slot) => {
        const hasFile = (docs[slot.id] || []).some((file) => file && (file.file || file.uploaded || file.docId));
        if (slot.required && !hasFile) {
          next[`doc_${slot.id}`] = 'This document is required.';
        }
      });
    }
    if (currentStep === 3) {
      if (!data.declarationAccepted) next.declarationAccepted = 'You must confirm the declaration before submitting.';
    }
    return next;
  }

  function goNext() {
    const nextErrors = validateStep(step);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setNotice('Please fix the highlighted fields before continuing.');
      scrollTop();
      return;
    }
    setNotice('');
    setStep((s) => Math.min(s + 1, APPLICATION_STEPS.length - 1));
    scrollTop();
  }

  function goBack() {
    setNotice('');
    setErrors({});
    setStep((s) => Math.max(s - 1, 0));
    scrollTop();
  }

  function jumpTo(target) {
    if (target >= step) return; // only allow going back freely
    setNotice('');
    setErrors({});
    setStep(target);
    scrollTop();
  }

  async function handleFiles(slotId, fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const slotErrors = [];
    const accepted = [];

    for (const file of incoming) {
      if (!ACCEPTED_TYPES.includes(file.type) && !ACCEPTED_EXT.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))) {
        slotErrors.push(file.name + ': unsupported file type.');
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        slotErrors.push(file.name + ': exceeds 5 MB limit.');
        continue;
      }
      const record = makeFileRecord(file);
      accepted.push(record);
    }

    if (accepted.length) {
      setDocs((prev) => ({ ...prev, [slotId]: [...(prev[slotId] || []), ...accepted] }));
      setErrors((e) => { const n = { ...e }; delete n['doc_' + slotId]; return n; });
    }
    setDocErrors((prev) => ({ ...prev, [slotId]: slotErrors }));
  }
  async function removeFile(slotId, fileId) {
    const target = (docs[slotId] || []).find((item) => item.id === fileId);
    if (target?.docId && target.uploaded) {
      try {
        await deleteDocument(target.docId);
      } catch {
        setNotice('Unable to remove the uploaded document. Please try again.');
        return;
      }
    }
    setDocs((prev) => {
      const list = prev[slotId] || [];
      const fileToRemove = list.find((item) => item.id === fileId);
      if (fileToRemove?.url) URL.revokeObjectURL(fileToRemove.url);
      return { ...prev, [slotId]: list.filter((item) => item.id !== fileId) };
    });
  }

  async function persistRecord(status) {
    if (!data.businessId || !data.approvalId) {
      throw new Error('Select a business and approval before saving.');
    }

    const payload = {
      businessId: data.businessId,
      approvalId: data.approvalId,
      complianceRecordId: renewalRecordId || draftToContinue?.complianceRecordId || '',
      applicant: {
        fullName: data.applicantFullName.trim(),
        email: data.applicantEmail.trim(),
        phone: data.applicantPhone.trim(),
        designation: data.applicantDesignation.trim(),
        idType: data.applicantIdType,
        idNumber: data.applicantIdNumber.trim(),
        correspondenceAddress: data.correspondenceAddress.trim(),
      },
      formValues: { ...data },
    };

    let application = activeDraftId
      ? await updateApplication(activeDraftId, payload)
      : await createApplication(payload);
    const backendId = application.applicationId;
    setActiveDraftId(backendId);

    let nextDocs = { ...docs };
    for (const slot of docSlots) {
      const pendingFiles = (nextDocs[slot.id] || []).filter((item) => item?.file);
      if (pendingFiles.length === 0) continue;

      const formData = new FormData();
      formData.append('slotId', slot.id);
      formData.append('slotLabel', slot.label);
      formData.append('documentType', inferDocumentType(slot.label));
      pendingFiles.forEach((item) => formData.append('files', item.file));

      const uploadResult = await uploadApplicationDocuments(backendId, formData);
      const uploadedDocs = uploadResult.documents || [];
      const existingUploaded = (nextDocs[slot.id] || []).filter((item) => item && !item.file && item.uploaded);
      nextDocs = {
        ...nextDocs,
        [slot.id]: [
          ...existingUploaded,
          ...uploadedDocs.map((doc) => ({
            id: doc.id,
            docId: doc.id,
            name: doc.name,
            size: doc.size,
            type: doc.type,
            status: doc.status,
            uploaded: true,
            url: null,
          })),
        ],
      };
    }
    setDocs(nextDocs);

    if (status === APPLICATION_DRAFT_STATUSES.SUBMITTED) {
      application = await submitApplication(backendId);
    } else {
      try {
        application = await getApplication(backendId);
      } catch {
        // The update response already contains the draft record.
      }
    }

    await refreshData();
    return application;
  }

  async function handleSaveDraft() {
    if (!data.businessId || !data.approvalId) {
      setErrors((e) => ({ ...e, businessId: !data.businessId ? 'Select a business before saving a draft.' : e.businessId, approvalId: !data.approvalId ? 'Select an approval before saving a draft.' : e.approvalId }));
      setStep(0);
      setNotice('Select a business and approval to save a draft.');
      scrollTop();
      return;
    }
    setIsSaving(true);
    setNotice('');
    try {
      const record = await persistRecord(APPLICATION_DRAFT_STATUSES.DRAFT);
      setSubmittedRecord({
        id: record.applicationNumber || record.id,
        businessName: record.businessName || selectedBusiness?.businessName || '',
        approvalName: record.approvalName || selectedApproval?.name || '',
        updatedAt: record.updatedAt,
        confirmationType: 'draft',
      });
      scrollTop();
    } catch (error) {
      setNotice(getApiErrorMessage(error, 'Unable to save the draft.'));
      scrollTop();
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSubmit() {
    // validate all steps
    const allErrors = { ...validateStep(0), ...validateStep(1), ...validateStep(2), ...validateStep(3) };
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      // jump to first invalid step
      const firstInvalid = [0, 1, 2, 3].find((s) => Object.keys(validateStep(s)).length > 0);
      setStep(firstInvalid ?? 3);
      setNotice('Some details need attention before submission. Please review the highlighted fields.');
      scrollTop();
      return;
    }
    setIsSaving(true);
    setNotice('');
    try {
      const record = await persistRecord(APPLICATION_DRAFT_STATUSES.SUBMITTED);
      setSubmittedRecord({
        id: record.applicationNumber || record.id,
        businessName: record.businessName || selectedBusiness?.businessName || '',
        approvalName: record.approvalName || selectedApproval?.name || '',
        updatedAt: record.updatedAt,
        confirmationType: 'submitted',
      });
      scrollTop();
    } catch (error) {
      setNotice(getApiErrorMessage(error, 'Unable to submit the application.'));
      scrollTop();
    } finally {
      setIsSaving(false);
    }
  }

  function startAnother() {
    setSubmittedRecord(null);
    setStep(0);
    setData({ ...createInitialApplicationData(), businessId: businesses[0]?.id || '', applicantFullName: user?.name || '', applicantEmail: user?.email || '' });
    setDocs({});
    setErrors({});
    setDocErrors({});
    setNotice('');
    setActiveDraftId('');
    setSearchParams({});
    scrollTop();
  }

  if (!businesses.length) {
    return (
      <section className="new-app-page" ref={topRef}>
        <div className="new-app-empty">
          <span aria-hidden="true" className="new-app-empty-icon"><Building2 size={26} /></span>
          <h2>Add a business first</h2>
          <p>You need at least one registered business profile before starting an application.</p>
          <Link className="business-primary-button" to="/business/businesses">Go to My Businesses <ArrowRight size={15} /></Link>
        </div>
      </section>
    );
  }

  if (submittedRecord) {
    const isSubmitted = submittedRecord.confirmationType === 'submitted';
    return (
      <section className="new-app-page" ref={topRef}>
        {applicationStorageError && <p className="application-storage-warning" role="alert">{applicationStorageError}</p>}
        <div className="new-app-confirmation">
          <span aria-hidden="true" className={`new-app-confirm-icon ${isSubmitted ? 'is-success' : 'is-draft'}`}>
            {isSubmitted ? <CheckCircle2 size={30} /> : <Save size={28} />}
          </span>
          <span className="new-app-confirm-eyebrow">{isSubmitted ? 'APPLICATION SUBMITTED' : 'DRAFT SAVED'}</span>
          <h2>{isSubmitted ? 'Application submitted successfully' : 'Your draft has been saved'}</h2>
          <p className="new-app-confirm-copy">
            {isSubmitted
              ? 'Your application and documents are now saved in BizFlow and available for administrator assignment and officer review.'
              : 'Your draft is stored in your BizFlow account so you can continue later.'}
          </p>

          <div className="new-app-confirm-card">
            <div className="new-app-confirm-row">
              <span>{isSubmitted ? 'Application number' : 'Draft reference'}</span>
              <strong className="new-app-confirm-ref">{submittedRecord.id}</strong>
            </div>
            <div className="new-app-confirm-row">
              <span>Status</span>
              <strong>{isSubmitted ? 'Submitted' : 'Draft'}</strong>
            </div>
            <div className="new-app-confirm-row">
              <span>Business</span>
              <strong>{submittedRecord.businessName}</strong>
            </div>
            <div className="new-app-confirm-row">
              <span>Approval</span>
              <strong>{submittedRecord.approvalName}</strong>
            </div>
            <div className="new-app-confirm-row">
              <span>{isSubmitted ? 'Submitted on' : 'Saved on'}</span>
              <strong>{formatAppDate(submittedRecord.updatedAt)}</strong>
            </div>
          </div>

          <div className="new-app-confirm-note">
            <Info aria-hidden="true" size={16} />
            <p>Your application status, timeline, documents and officer remarks are available in My Applications.</p>
          </div>

          <div className="new-app-confirm-actions">
            <Link className="business-primary-button" to="/business/applications">Go to My Applications <ArrowRight size={15} /></Link>
            <button className="business-secondary-button" onClick={startAnother} type="button">Start another application</button>
          </div>
        </div>
      </section>
    );
  }

  const stepValid = (idx) => Object.keys(validateStep(idx)).length === 0;

  return (
    <section className="new-app-page" ref={topRef}>
      <div className="new-app-intro">
        <div>
          <span className="approval-discovery-eyebrow">APPLICATION WORKSPACE</span>
          <h2>New application</h2>
          <p>Complete the steps below to prepare your application. Your information is saved securely to your BizFlow account.</p>
        </div>
        <span className="approval-location-chip"><ShieldCheck aria-hidden="true" size={14} /> Secure workflow</span>
      </div>

      {applicationStorageError && <p className="application-storage-warning" role="alert">{applicationStorageError}</p>}

      {isDeactivatedRenewal && (
        <div className="new-app-demo-banner" role="note">
          <AlertTriangle aria-hidden="true" size={17} />
          <p><strong>Deactivated approval (renewal only).</strong> This approval is no longer offered for new applications, but you can renew your existing compliance record.</p>
        </div>
      )}

      <div className="new-app-demo-banner" role="note">
        <AlertTriangle aria-hidden="true" size={17} />
        <p><strong>Application workflow.</strong> Select a registered business and approval, provide applicant details, and upload the required documents. Deliverables are reviewed by an assigned officer.</p>
      </div>

      <ol className="new-app-stepper" aria-label="Application steps">
        {APPLICATION_STEPS.map((s, idx) => {
          const state = idx === step ? 'current' : idx < step ? 'done' : 'upcoming';
          return (
            <li className={`new-app-step new-app-step--${state}`} key={s.id}>
              <button
                type="button"
                className="new-app-step-button"
                onClick={() => jumpTo(idx)}
                disabled={idx > step}
                aria-current={idx === step ? 'step' : undefined}
                aria-label={`Step ${idx + 1}: ${s.label}${idx < step ? ' (completed, click to edit)' : ''}`}
              >
                <span className="new-app-step-index">{idx < step ? <CheckCircle2 size={16} /> : idx + 1}</span>
                <span className="new-app-step-label">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {notice && (
        <div className="new-app-notice" role="alert">
          <AlertTriangle aria-hidden="true" size={16} />
          <span>{notice}</span>
        </div>
      )}

      <div className="new-app-layout">
        <div className="new-app-main">
          {step === 0 && (
            <div className="new-app-panel">
              <div className="new-app-panel-head">
                <div>
                  <span className="new-app-panel-eyebrow">Step 1 of 4</span>
                  <h3>Business &amp; approval details</h3>
                  <p>Choose the business and the approval you want to prepare. Details are carried forward when you start from discovery.</p>
                </div>
              </div>

              <div className="new-app-form-grid">
                <label className={`new-app-field ${errors.businessId ? 'has-error' : ''}`}>
                  <span className="new-app-label">Registered business <span className="req">*</span></span>
                  <select value={data.businessId} onChange={(e) => update('businessId', e.target.value)}>
                    <option value="">Select a business</option>
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>{b.businessName} — {b.category}</option>
                    ))}
                  </select>
                  {errors.businessId && <span className="new-app-error">{errors.businessId}</span>}
                </label>

                <label className={`new-app-field ${errors.approvalId ? 'has-error' : ''}`}>
                  <span className="new-app-label">Approval / licence <span className="req">*</span></span>
                  <select value={data.approvalId} onChange={(e) => update('approvalId', e.target.value)}>
                    <option value="">Select an approval</option>
                    {availableApprovals.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                  {errors.approvalId && <span className="new-app-error">{errors.approvalId}</span>}
                  {selectedBusiness && (
                    <span className="new-app-hint">Showing approvals relevant to <strong>{selectedBusiness.category}</strong>. You can change the business to see other options.</span>
                  )}
                </label>
              </div>

              {selectedApproval && (
                <div className="new-app-selection-card">
                  <div className="new-app-selection-icon"><FileCheck2 size={18} /></div>
                  <div className="new-app-selection-body">
                    <div className="new-app-selection-top">
                      <strong>{selectedApproval.name}</strong>
                      <span className="new-app-pill">{selectedApproval.department}</span>
                    </div>
                    <p>{selectedApproval.shortDescription}</p>
                    <div className="new-app-selection-meta">
                      <span><Info size={13} /> {selectedApproval.categories.join(', ')}</span>
                      {selectedApproval.isDemoData && <span className="new-app-demo-tag">DEMO • UNVERIFIED</span>}
                    </div>
                  </div>
                </div>
              )}

              <div className="new-app-divider" />
              <div className="new-app-subhead">
                <h4>Approval-specific details</h4>
                <p>These fields are tailored to the selected approval category.</p>
              </div>

              <div className="new-app-form-grid">
                {approvalFields.map((field) => (
                  <label key={field.id} className={`new-app-field ${field.type === 'textarea' ? 'new-app-field--full' : ''} ${errors[field.id] ? 'has-error' : ''}`}>
                    <span className="new-app-label">{field.label} {field.required && <span className="req">*</span>}</span>
                    {field.type === 'select' ? (
                      <select value={data[field.id] || ''} onChange={(e) => update(field.id, e.target.value)}>
                        <option value="">Select an option</option>
                        {field.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                      </select>
                    ) : field.type === 'textarea' ? (
                      <textarea
                        rows={4}
                        value={data[field.id] || ''}
                        onChange={(e) => update(field.id, e.target.value)}
                        placeholder={field.placeholder || ''}
                      />
                    ) : (
                      <input
                        type="text"
                        value={data[field.id] || ''}
                        onChange={(e) => update(field.id, e.target.value)}
                        placeholder={field.placeholder || ''}
                      />
                    )}
                    {field.help && <span className="new-app-hint">{field.help}</span>}
                    {errors[field.id] && <span className="new-app-error">{errors[field.id]}</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="new-app-panel">
              <div className="new-app-panel-head">
                <div>
                  <span className="new-app-panel-eyebrow">Step 2 of 4</span>
                  <h3>Applicant information</h3>
                  <p>Provide contact and identity details for the person submitting this application.</p>
                </div>
              </div>

              <div className="new-app-form-grid">
                <label className={`new-app-field ${errors.applicantFullName ? 'has-error' : ''}`}>
                  <span className="new-app-label">Full name <span className="req">*</span></span>
                  <input type="text" value={data.applicantFullName} onChange={(e) => update('applicantFullName', e.target.value)} placeholder="Applicant full name" autoComplete="name" />
                  {errors.applicantFullName && <span className="new-app-error">{errors.applicantFullName}</span>}
                </label>

                <label className={`new-app-field ${errors.applicantDesignation ? 'has-error' : ''}`}>
                  <span className="new-app-label">Designation / role <span className="req">*</span></span>
                  <input type="text" value={data.applicantDesignation} onChange={(e) => update('applicantDesignation', e.target.value)} placeholder="e.g. Owner, Director, Manager" />
                  {errors.applicantDesignation && <span className="new-app-error">{errors.applicantDesignation}</span>}
                </label>

                <label className={`new-app-field ${errors.applicantEmail ? 'has-error' : ''}`}>
                  <span className="new-app-label">Email address <span className="req">*</span></span>
                  <input type="email" value={data.applicantEmail} onChange={(e) => update('applicantEmail', e.target.value)} placeholder="name@example.com" autoComplete="email" />
                  {errors.applicantEmail && <span className="new-app-error">{errors.applicantEmail}</span>}
                </label>

                <label className={`new-app-field ${errors.applicantPhone ? 'has-error' : ''}`}>
                  <span className="new-app-label">Phone number <span className="req">*</span></span>
                  <input type="tel" value={data.applicantPhone} onChange={(e) => update('applicantPhone', e.target.value)} placeholder="+91 XXXXX XXXXX" autoComplete="tel" />
                  {errors.applicantPhone && <span className="new-app-error">{errors.applicantPhone}</span>}
                </label>

                <label className={`new-app-field ${errors.applicantIdType ? 'has-error' : ''}`}>
                  <span className="new-app-label">ID document type <span className="req">*</span></span>
                  <select value={data.applicantIdType} onChange={(e) => update('applicantIdType', e.target.value)}>
                    <option value="">Select ID type</option>
                    {APPLICANT_ID_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                  {errors.applicantIdType && <span className="new-app-error">{errors.applicantIdType}</span>}
                </label>

                <label className={`new-app-field ${errors.applicantIdNumber ? 'has-error' : ''}`}>
                  <span className="new-app-label">ID number <span className="req">*</span></span>
                  <input type="text" value={data.applicantIdNumber} onChange={(e) => update('applicantIdNumber', e.target.value)} placeholder="Enter ID number" />
                  <span className="new-app-hint">Do not enter real sensitive ID numbers.</span>
                  {errors.applicantIdNumber && <span className="new-app-error">{errors.applicantIdNumber}</span>}
                </label>

                <label className={`new-app-field new-app-field--full ${errors.correspondenceAddress ? 'has-error' : ''}`}>
                  <span className="new-app-label">Correspondence address <span className="req">*</span></span>
                  <textarea rows={3} value={data.correspondenceAddress} onChange={(e) => update('correspondenceAddress', e.target.value)} placeholder="Full correspondence address" />
                  {errors.correspondenceAddress && <span className="new-app-error">{errors.correspondenceAddress}</span>}
                </label>
              </div>

              <div className="new-app-inline-note">
                <UserRound aria-hidden="true" size={16} />
                <p>Applicant details are kept with this application record and can be reviewed before submission.</p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="new-app-panel">
              <div className="new-app-panel-head">
                <div>
                  <span className="new-app-panel-eyebrow">Step 3 of 4</span>
                  <h3>Required documents</h3>
                  <p>Upload the required documents for this application. Files are stored securely on the BizFlow server and are only accessible to you and the reviewing officer.</p>
                </div>
              </div>

              <div className="new-app-docs">
                {docSlots.map((slot) => {
                  const files = docs[slot.id] || [];
                  const slotError = errors[`doc_${slot.id}`];
                  const slotMsgs = docErrors[slot.id] || [];
                  return (
                    <div className={`new-app-doc-card ${slotError ? 'has-error' : ''}`} key={slot.id}>
                      <div className="new-app-doc-head">
                        <div>
                          <div className="new-app-doc-title-row">
                            <span className="new-app-doc-icon"><Paperclip size={15} /></span>
                            <strong>{slot.label}</strong>
                            {slot.required ? <span className="new-app-required-pill">Required</span> : <span className="new-app-optional-pill">Optional</span>}
                          </div>
                          <p>{slot.hint}</p>
                        </div>
                      </div>

                      <label className="new-app-upload">
                        <input
                          type="file"
                          accept={ACCEPTED_EXT}
                          multiple
                          onChange={(e) => { handleFiles(slot.id, e.target.files); e.target.value = ''; }}
                        />
                        <span className="new-app-upload-icon"><UploadCloud size={18} /></span>
                        <span className="new-app-upload-copy">
                          <strong>Click to upload</strong> or choose files
                          <small>PDF, JPG, JPEG, PNG • Max 5 MB each</small>
                        </span>
                      </label>

                      {slotError && <span className="new-app-error">{slotError}</span>}
                      {slotMsgs.length > 0 && (
                        <ul className="new-app-doc-errors">
                          {slotMsgs.map((msg, i) => <li key={i}>{msg}</li>)}
                        </ul>
                      )}

                      {files.length > 0 && (
                        <ul className="new-app-file-list">
                          {files.map((file) => (
                            <li className="new-app-file" key={file.id}>
                              <span className="new-app-file-icon"><FileText size={16} /></span>
                              <div className="new-app-file-meta">
                                <strong title={file.name}>{file.name}</strong>
                                <span>
                                  {formatBytes(file.size)}
                                  {file.type ? ` • ${file.type.split('/').pop().toUpperCase()}` : ''}
                                  {file.uploaded ? ' • Uploaded' : ' • Ready to upload'}
                                </span>
                              </div>
                              <div className="new-app-file-actions">
                                {file.url && isPreviewable(file) && (
                                  <button type="button" className="new-app-file-btn" onClick={() => setPreviewFile(file)}>Preview</button>
                                )}
                                <button type="button" className="new-app-file-btn new-app-file-btn--danger" onClick={() => removeFile(slot.id, file.id)} aria-label={`Remove ${file.name}`}>
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="new-app-panel">
              <div className="new-app-panel-head">
                <div>
                  <span className="new-app-panel-eyebrow">Step 4 of 4</span>
                  <h3>Review &amp; submit</h3>
                  <p>Review your application details before saving a draft or submitting.</p>
                </div>
              </div>

              <div className="new-app-review">
                <div className="new-app-review-section">
                  <div className="new-app-review-head">
                    <h4><Building2 size={15} /> Business &amp; approval</h4>
                    <button type="button" className="new-app-edit-link" onClick={() => jumpTo(0)}>Edit</button>
                  </div>
                  <dl className="new-app-review-grid">
                    <div><dt>Business</dt><dd>{selectedBusiness?.businessName || '-'}</dd></div>
                    <div><dt>Category</dt><dd>{selectedBusiness?.category || '-'}</dd></div>
                    <div><dt>Approval</dt><dd>{selectedApproval?.name || '-'}</dd></div>
                    <div><dt>Department</dt><dd>{selectedApproval?.department || '-'}</dd></div>
                    {approvalFields.map((f) => (
                      <div key={f.id} className={f.type === 'textarea' ? 'span-2' : ''}>
                        <dt>{f.label}</dt>
                        <dd>{data[f.id] || '-'}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="new-app-review-section">
                  <div className="new-app-review-head">
                    <h4><UserRound size={15} /> Applicant information</h4>
                    <button type="button" className="new-app-edit-link" onClick={() => jumpTo(1)}>Edit</button>
                  </div>
                  <dl className="new-app-review-grid">
                    <div><dt>Full name</dt><dd>{data.applicantFullName || '-'}</dd></div>
                    <div><dt>Designation</dt><dd>{data.applicantDesignation || '-'}</dd></div>
                    <div><dt>Email</dt><dd>{data.applicantEmail || '-'}</dd></div>
                    <div><dt>Phone</dt><dd>{data.applicantPhone || '-'}</dd></div>
                    <div><dt>ID type</dt><dd>{data.applicantIdType || '-'}</dd></div>
                    <div><dt>ID number</dt><dd>{data.applicantIdNumber ? '••••' + data.applicantIdNumber.slice(-4) : '-'}</dd></div>
                    <div className="span-2"><dt>Correspondence address</dt><dd>{data.correspondenceAddress || '-'}</dd></div>
                  </dl>
                </div>

                <div className="new-app-review-section">
                  <div className="new-app-review-head">
                    <h4><Paperclip size={15} /> Documents</h4>
                    <button type="button" className="new-app-edit-link" onClick={() => jumpTo(2)}>Edit</button>
                  </div>
                  <ul className="new-app-review-docs">
                    {docSlots.map((slot) => {
                      const files = docs[slot.id] || [];
                      return (
                        <li key={slot.id} className="new-app-review-doc">
                          <span className="new-app-review-doc-name">
                            {files.length > 0 ? <CheckCircle2 size={14} className="ok" /> : <span className={`new-app-review-doc-dot ${slot.required ? 'missing' : ''}`} />}
                            {slot.label}
                          </span>
                          <span className="new-app-review-doc-status">
                            {files.length > 0 ? `${files.length} file${files.length > 1 ? 's' : ''} attached` : (slot.required ? 'Missing (required)' : 'Not provided')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              <label className={`new-app-declaration ${errors.declarationAccepted ? 'has-error' : ''}`}>
                <input
                  type="checkbox"
                  checked={data.declarationAccepted}
                  onChange={(e) => update('declarationAccepted', e.target.checked)}
                />
                <span>
                  <strong>Application declaration</strong>
                  <small>I confirm the details provided are accurate and understand this application will be reviewed by BizFlow officers.</small>
                </span>
              </label>
              {errors.declarationAccepted && <span className="new-app-error">{errors.declarationAccepted}</span>}
            </div>
          )}

          <div className="new-app-actions">
            <div className="new-app-actions-left">
              {step > 0 && (
                <button type="button" className="business-secondary-button" onClick={goBack}>
                  <ArrowLeft size={15} /> Back
                </button>
              )}
            </div>
            <div className="new-app-actions-right">
              <button type="button" className="new-app-draft-btn" disabled={isSaving} onClick={handleSaveDraft}>
                <Save size={15} /> {isSaving ? 'Saving…' : 'Save as draft'}
              </button>
              {step < APPLICATION_STEPS.length - 1 ? (
                <button type="button" className="business-primary-button" onClick={goNext}>
                  Continue <ArrowRight size={15} />
                </button>
              ) : (
                <button type="button" className="business-primary-button" disabled={isSaving} onClick={handleSubmit}>
                  {isSaving ? 'Submitting…' : 'Submit application'} <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
        </div>

        <aside className="new-app-aside">
          <div className="new-app-aside-card">
            <h4>Application summary</h4>
            <div className="new-app-aside-row">
              <span>Business</span>
              <strong>{selectedBusiness?.businessName || 'Not selected'}</strong>
            </div>
            <div className="new-app-aside-row">
              <span>Approval</span>
              <strong>{selectedApproval?.name || 'Not selected'}</strong>
            </div>
            <div className="new-app-aside-row">
              <span>Department</span>
              <strong>{selectedApproval?.department || '—'}</strong>
            </div>
            <div className="new-app-aside-row">
              <span>Documents attached</span>
              <strong>{Object.values(docs).reduce((n, list) => n + (list?.length || 0), 0)}</strong>
            </div>
          </div>

          <div className="new-app-aside-card new-app-aside-card--muted">
            <h4><Info size={14} /> Before you submit</h4>
            <ul className="new-app-aside-list">
              <li>All details are saved to your BizFlow account.</li>
              <li>Submitted applications are routed to an officer.</li>
              <li>You can go back to edit any step before submitting.</li>
              <li>Use "Save as draft" to continue later.</li>
            </ul>
          </div>
        </aside>
      </div>

      {previewFile && (
        <div
          className="new-app-preview-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="File preview"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewFile(null); }}
        >
          <div className="new-app-preview" ref={previewDialogRef} tabIndex={-1}>
            <div className="new-app-preview-head">
              <div>
                <strong>{previewFile.name}</strong>
                <span>{formatBytes(previewFile.size)}</span>
              </div>
              <button type="button" className="new-app-preview-close" onClick={() => setPreviewFile(null)} aria-label="Close preview"><X size={18} /></button>
            </div>
            <div className="new-app-preview-body">
              {previewFile.type?.startsWith('image/') ? (
                <img src={previewFile.url} alt={previewFile.name} className="new-app-preview-img" />
              ) : previewFile.type === 'application/pdf' ? (
                <iframe title={previewFile.name} src={previewFile.url} className="new-app-preview-frame" />
              ) : (
                <div className="new-app-preview-fallback"><FileUp size={28} /><p>Preview not available for this file type.</p></div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default NewApplication;

