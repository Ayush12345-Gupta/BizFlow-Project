const MAX_ACTIVITY_DETAIL_LENGTH = 240;

const STATUS_LABELS_BY_ACTION = {
  'under review': 'Under Review',
  'application under review': 'Under Review',
  'correction required': 'Correction Required',
  'application correction required': 'Correction Required',
  approved: 'Approved',
  'application approved': 'Approved',
  rejected: 'Rejected',
  'application rejected': 'Rejected',
  submitted: 'Submitted',
  'application submitted': 'Submitted',
};

export function normalizeActivityText(value, maxLength = MAX_ACTIVITY_DETAIL_LENGTH) {
  if (value === undefined || value === null) return '';
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text || text === '[object Object]') return '';
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function conciseUserRemark(value, maxLength = 200) {
  if (value === undefined || value === null) return '';
  const raw = String(value);
  if (!raw || /[\r\n]/.test(raw)) return '';
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || text === '[object Object]' || text.length > maxLength) return '';
  return text;
}

export function buildApplicationStatusDescription(applicationNumber, statusLabel) {
  return `Application ${applicationNumber} moved to ${statusLabel}.`;
}

export function activityStatusLabel(value) {
  return STATUS_LABELS_BY_ACTION[String(value || '').trim().toLowerCase()] || '';
}

function isCompactActivityText(value) {
  if (typeof value !== 'string') return false;
  return value.length <= MAX_ACTIVITY_DETAIL_LENGTH && !/[\r\n]/.test(value);
}

function extractApplicationNumber(value) {
  const text = String(value || '');
  const leading = text.split(/\r?\n|—/)[0]?.trim() || '';
  if (leading && leading.length <= 40 && /^[A-Za-z0-9-]+$/.test(leading) && /\d/.test(leading)) {
    return leading;
  }
  const match = text.match(/[A-Z]{2,}-\d{4}-[A-Za-z0-9]+/);
  return match ? match[0] : '';
}

export function sanitizeActivityDescription(value, { applicationNumber = '', action = '' } = {}) {
  const raw = String(value ?? '');
  if (isCompactActivityText(raw)) return raw.trim();
  const statusLabel = activityStatusLabel(action);
  const number = applicationNumber || extractApplicationNumber(raw);
  if (statusLabel && number) return buildApplicationStatusDescription(number, statusLabel);
  return normalizeActivityText(raw);
}

export function sanitizeAuditDescription(value, action = '') {
  const raw = String(value ?? '');
  if (isCompactActivityText(raw)) return raw.trim();
  const statusLabel = activityStatusLabel(action);
  if (statusLabel) {
    const number = extractApplicationNumber(raw);
    if (number) return buildApplicationStatusDescription(number, statusLabel);
  }
  return normalizeActivityText(raw);
}

export { MAX_ACTIVITY_DETAIL_LENGTH };
