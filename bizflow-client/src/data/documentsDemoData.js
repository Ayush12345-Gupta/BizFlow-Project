export const DOCUMENT_TYPES = [
  'Identity Proof',
  'Address Proof',
  'Business Registration',
  'Licence / Permit',
  'Tax Document',
  'Premises Document',
  'Supporting Document',
  'Other',
];

export const VERIFICATION_STATUSES = {
  VERIFIED: 'verified',
  PENDING: 'pending',
  REJECTED: 'rejected',
  REQUIRES_CORRECTION: 'requires_correction',
  EXPIRING_SOON: 'expiring_soon',
};

export const VERIFICATION_STATUS_OPTIONS = [
  { value: VERIFICATION_STATUSES.VERIFIED, label: 'Verified' },
  { value: VERIFICATION_STATUSES.PENDING, label: 'Pending verification' },
  { value: VERIFICATION_STATUSES.REJECTED, label: 'Rejected' },
  { value: VERIFICATION_STATUSES.REQUIRES_CORRECTION, label: 'Requires correction' },
  { value: VERIFICATION_STATUSES.EXPIRING_SOON, label: 'Expiring soon' },
];

export const DOC_STATUS_LABELS = {
  [VERIFICATION_STATUSES.VERIFIED]: 'Verified',
  [VERIFICATION_STATUSES.PENDING]: 'Pending verification',
  [VERIFICATION_STATUSES.REJECTED]: 'Rejected',
  [VERIFICATION_STATUSES.REQUIRES_CORRECTION]: 'Requires correction',
  [VERIFICATION_STATUSES.EXPIRING_SOON]: 'Expiring soon',
};

export const ACCEPTED_DOC_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];
export const ACCEPTED_DOC_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_DOCUMENT_SIZE = 5 * 1024 * 1024;
export const MAX_PREVIEW_DATA_URL_SIZE = 1.5 * 1024 * 1024; // only persist preview for smaller files

export const DOCUMENTS_STORAGE_KEY = 'bizflow.documents.v1';

export function formatBytes(bytes) {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDocDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDocDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function getFileExtension(name = '') {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function isAcceptedDocumentFile(file) {
  if (!file) return { ok: false, reason: 'No file selected.' };
  const ext = getFileExtension(file.name);
  const typeOk = ACCEPTED_DOC_MIME_TYPES.includes(file.type) || ACCEPTED_DOC_EXTENSIONS.includes(ext);
  if (!typeOk) return { ok: false, reason: 'Unsupported file type. Upload PDF, JPG, JPEG, or PNG.' };
  if (file.size > MAX_DOCUMENT_SIZE) return { ok: false, reason: 'File is too large. Maximum size is 5 MB.' };
  if (file.size === 0) return { ok: false, reason: 'The selected file is empty.' };
  return { ok: true, reason: '' };
}

export function makeDocumentId() {
  return `DOC-${Date.now().toString().slice(-7)}-${Math.floor(100 + Math.random() * 900)}`;
}

export function makeVersionId() {
  return `VER-${Date.now().toString().slice(-7)}-${Math.floor(100 + Math.random() * 900)}`;
}

export function guessDocumentType(name = '') {
  const n = name.toLowerCase();
  if (n.includes('aadhaar') || n.includes('pan') || n.includes('passport') || n.includes('id')) return 'Identity Proof';
  if (n.includes('address') || n.includes('utility') || n.includes('bill') || n.includes('rent')) return 'Address Proof';
  if (n.includes('gst') || n.includes('tax') || n.includes('tds')) return 'Tax Document';
  if (n.includes('license') || n.includes('licence') || n.includes('permit') || n.includes('noc')) return 'Licence / Permit';
  if (n.includes('registration') || n.includes('incorporation') || n.includes('certificate')) return 'Business Registration';
  if (n.includes('plan') || n.includes('layout') || n.includes('premises') || n.includes('deed')) return 'Premises Document';
  return 'Supporting Document';
}

export function isPreviewableType(type = '', name = '') {
  const ext = getFileExtension(name);
  return type === 'application/pdf' || type.startsWith('image/') || ext === '.pdf' || ['.jpg', '.jpeg', '.png'].includes(ext);
}

export function isImageType(type = '', name = '') {
  const ext = getFileExtension(name);
  return type.startsWith('image/') || ['.jpg', '.jpeg', '.png'].includes(ext);
}

