import api from './api.js';
import {
  APPLICATION_STATUSES,
  getApplicationStatusLabel,
} from '../data/applicationsDemoData.js';
import { DEMO_OFFICER_SLA_DAYS, OFFICER_PRIORITY_OPTIONS } from '../data/officerDemoData.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function getOfficerIdentity(user) {
  return {
    id: user?.id || user?.userId || '',
    name: user?.name || 'Officer',
    department: user?.department || '',
    designation: user?.designation || '',
    phone: user?.phone || '',
    avatarDataUrl: user?.avatarDataUrl || '',
  };
}

export function getOfficerWorkload(applications = [], officerId) {
  return applications.filter((application) => {
    if (!application?.id || application.status === APPLICATION_STATUSES.DRAFT) return false;
    const assignedTo = application.assignedOfficerId || application.assignedToId;
    return !assignedTo || !officerId || assignedTo === officerId;
  });
}

export function getApplicationSla(application, now = new Date()) {
  if (!application?.submittedAt || [
    APPLICATION_STATUSES.APPROVED,
    APPLICATION_STATUSES.REJECTED,
  ].includes(application.status)) {
    return { state: 'not-applicable', deadlineAt: null, remainingDays: null, label: 'Not applicable' };
  }

  const submittedAt = Date.parse(application.submittedAt);
  if (Number.isNaN(submittedAt)) {
    return { state: 'unknown', deadlineAt: null, remainingDays: null, label: 'Date unavailable' };
  }

  const deadlineAt = new Date(submittedAt + (DEMO_OFFICER_SLA_DAYS * DAY_IN_MS));
  const remainingMs = deadlineAt.getTime() - now.getTime();
  const remainingDays = Math.ceil(remainingMs / DAY_IN_MS);

  if (remainingMs < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(remainingMs) / DAY_IN_MS));
    return {
      state: 'overdue',
      deadlineAt,
      remainingDays,
      label: `${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue`,
    };
  }
  if (remainingDays <= 1) {
    return { state: 'approaching', deadlineAt, remainingDays, label: 'Due soon' };
  }
  return { state: 'on-track', deadlineAt, remainingDays, label: `${remainingDays} days remaining` };
}

export function getApplicationPriority(application, now = new Date()) {
  const storedPriority = String(application?.priority || '').toLowerCase();
  if (OFFICER_PRIORITY_OPTIONS.some(({ value }) => value === storedPriority)) return storedPriority;
  const sla = getApplicationSla(application, now);
  if (sla.state === 'overdue' || sla.state === 'approaching') return 'high';
  if (sla.remainingDays !== null && sla.remainingDays <= 3) return 'medium';
  return 'normal';
}

export function getOfficerActivity(applications = []) {
  return applications
    .filter((application) => application.status !== APPLICATION_STATUSES.DRAFT)
    .flatMap((application) => [
      ...(application.officerActivity || []).map((activity) => ({
        ...activity,
        applicationId: application.id,
        businessName: application.businessName,
        approvalName: application.approvalName,
      })),
      ...(application.statusHistory || [])
        .filter((event) => !(application.officerActivity || []).some((activity) => (
          activity.at === event.at && activity.action === getApplicationStatusLabel(event.status)
        )))
        .map((event) => ({
          id: `${application.id}-${event.status}-${event.at}`,
          at: event.at,
          actor: 'Application workflow',
          action: getApplicationStatusLabel(event.status),
          detail: event.note,
          applicationId: application.id,
          businessName: application.businessName,
          approvalName: application.approvalName,
        })),
    ])
    .filter((activity) => activity.at && !Number.isNaN(Date.parse(activity.at)))
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
}

export async function getOfficerApplication(applicationId) {
  const { data } = await api.get(`/officer/applications/${applicationId}`);
  return data.application;
}

export async function updateApplicationStatus(applicationId, payload) {
  const { data } = await api.patch(`/officer/applications/${applicationId}/status`, payload);
  return data.application;
}

export async function addInternalNote(applicationId, text) {
  const { data } = await api.post(`/officer/applications/${applicationId}/notes`, { text });
  return data.application;
}

const officerReviewService = {
  getOfficerIdentity,
  getOfficerWorkload,
  getApplicationSla,
  getApplicationPriority,
  getOfficerActivity,
  getOfficerApplication,
  updateApplicationStatus,
  addInternalNote,
};

export default officerReviewService;
