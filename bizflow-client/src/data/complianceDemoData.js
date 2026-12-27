export const COMPLIANCE_STATUSES = {
  ACTIVE: 'active',
  EXPIRING_SOON: 'expiring-soon',
  EXPIRED: 'expired',
  RENEWAL_PENDING: 'renewal-pending',
};

export const COMPLIANCE_STATUS_OPTIONS = [
  { value: COMPLIANCE_STATUSES.ACTIVE, label: 'Active' },
  { value: COMPLIANCE_STATUSES.EXPIRING_SOON, label: 'Expiring soon' },
  { value: COMPLIANCE_STATUSES.EXPIRED, label: 'Expired' },
  { value: COMPLIANCE_STATUSES.RENEWAL_PENDING, label: 'Renewal pending' },
];

export const RENEWAL_PURPOSE = 'Renewal / continuation (demo)';
