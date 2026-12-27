import api from './api.js';
import {
  COMPLIANCE_STATUSES,
  RENEWAL_PURPOSE,
} from '../data/complianceDemoData.js';
import { APPLICATION_STATUSES } from '../data/applicationsDemoData.js';

export async function listComplianceRecords() {
  const { data } = await api.get('/compliance');
  return data.complianceRecords || [];
}

export async function getComplianceRecord(id) {
  const { data } = await api.get(`/compliance/${id}`);
  return data.complianceRecord;
}

export function getComplianceDaysRemaining(expiryDate, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate || '')) return null;
  const [year, month, day] = expiryDate.split('-').map(Number);
  const expiry = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (Number.isNaN(expiry)) return null;
  return Math.round((expiry - today) / 86_400_000);
}

export function isRenewalApplication(application, recordId) {
  return application.complianceRecordId === recordId
    && application.formValues?.applicationPurpose === RENEWAL_PURPOSE;
}

export function getComplianceStatus(record, applications = [], now = new Date()) {
  const renewalInProgress = applications.some((application) => (
    isRenewalApplication(application, record.id)
    && [
      APPLICATION_STATUSES.SUBMITTED,
      APPLICATION_STATUSES.UNDER_REVIEW,
      APPLICATION_STATUSES.ACTION_REQUIRED,
    ].includes(application.status)
  ));

  if (renewalInProgress) return COMPLIANCE_STATUSES.RENEWAL_PENDING;

  const daysRemaining = getComplianceDaysRemaining(record.expiryDate, now);
  if (daysRemaining === null) return null;
  if (daysRemaining < 0) return COMPLIANCE_STATUSES.EXPIRED;
  if (daysRemaining <= 30) return COMPLIANCE_STATUSES.EXPIRING_SOON;
  return COMPLIANCE_STATUSES.ACTIVE;
}

export function getComplianceRenewalHistory(record, applications = []) {
  const recordedApplicationRefs = new Set();
  (record.history || []).forEach((entry) => {
    if (entry.applicationId) recordedApplicationRefs.add(entry.applicationId);
    if (entry.applicationNumber) recordedApplicationRefs.add(entry.applicationNumber);
  });
  const renewalEntries = applications
    .filter((application) => (
      isRenewalApplication(application, record.id)
      && application.status !== APPLICATION_STATUSES.DRAFT
      && !recordedApplicationRefs.has(application.id)
      && !recordedApplicationRefs.has(application.applicationId)
    ))
    .map((application) => ({
      id: application.id,
      title: `Renewal application ${application.id}`,
      date: application.submittedAt || application.updatedAt,
      note: `${application.status.replaceAll('-', ' ')}.`,
    }));

  return [...(record.history || []), ...renewalEntries]
    .sort((left, right) => new Date(left.date) - new Date(right.date));
}

const complianceService = {
  listComplianceRecords,
  getComplianceRecord,
  getComplianceDaysRemaining,
  isRenewalApplication,
  getComplianceStatus,
  getComplianceRenewalHistory,
};

export default complianceService;
