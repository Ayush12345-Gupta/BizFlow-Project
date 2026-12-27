export const ROLES = {
  BUSINESS: 'business',
  OFFICER: 'officer',
  ADMIN: 'admin',
};

export const APPLICATION_STATUS = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  CORRECTION_REQUIRED: 'Correction Required',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const APPLICATION_STATUS_TO_SLUG = {
  [APPLICATION_STATUS.DRAFT]: 'draft',
  [APPLICATION_STATUS.SUBMITTED]: 'submitted',
  [APPLICATION_STATUS.UNDER_REVIEW]: 'under-review',
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: 'action-required',
  [APPLICATION_STATUS.APPROVED]: 'approved',
  [APPLICATION_STATUS.REJECTED]: 'rejected',
};

export const APPLICATION_SLUG_TO_STATUS = Object.fromEntries(
  Object.entries(APPLICATION_STATUS_TO_SLUG).map(([canonical, slug]) => [slug, canonical]),
);

export const APPLICATION_STATUS_LABELS = {
  [APPLICATION_STATUS.DRAFT]: 'Draft',
  [APPLICATION_STATUS.SUBMITTED]: 'Submitted',
  [APPLICATION_STATUS.UNDER_REVIEW]: 'Under review',
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: 'Correction Required',
  [APPLICATION_STATUS.APPROVED]: 'Approved',
  [APPLICATION_STATUS.REJECTED]: 'Rejected',
};

export const APPLICATION_STATUSES = Object.values(APPLICATION_STATUS);

export const ACTIVE_APPLICATION_STATUSES = [
  APPLICATION_STATUS.SUBMITTED,
  APPLICATION_STATUS.UNDER_REVIEW,
  APPLICATION_STATUS.CORRECTION_REQUIRED,
];

export const TERMINAL_APPLICATION_STATUSES = [
  APPLICATION_STATUS.APPROVED,
  APPLICATION_STATUS.REJECTED,
];

export function toApplicationSlug(status) {
  if (!status) return '';
  if (APPLICATION_STATUS_TO_SLUG[status]) return APPLICATION_STATUS_TO_SLUG[status];
  if (APPLICATION_SLUG_TO_STATUS[status]) return status;
  return String(status).toLowerCase().replace(/\s+/g, '-');
}

export function toApplicationCanonical(status) {
  if (!status) return '';
  if (APPLICATION_STATUSES.includes(status)) return status;
  if (APPLICATION_SLUG_TO_STATUS[status]) return APPLICATION_SLUG_TO_STATUS[status];
  const normalized = String(status).replace(/-/g, ' ').trim().toLowerCase();
  return APPLICATION_STATUSES.find((item) => item.toLowerCase() === normalized) || null;
}

export const DOCUMENT_VERIFICATION_STATUSES = [
  'pending',
  'verified',
  'rejected',
  'requires_correction',
  'expiring_soon',
];

export const DEFAULT_BUSINESS_CATEGORIES = [
  'Manufacturing',
  'Restaurant/Food',
  'Retail/Shops',
  'IT/IT Services',
  'Startup/Small Business',
  'Other',
];

export const DEFAULT_ADMIN_SETTINGS = {
  emailNotifications: true,
  weeklySummary: false,
  compactTables: false,
  timezone: 'Asia/Kolkata',
};
