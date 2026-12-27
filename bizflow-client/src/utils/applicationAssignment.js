import { APPLICATION_STATUSES } from '../data/applicationsDemoData.js';

export const FINALIZED_APPLICATION_STATUSES = [
  APPLICATION_STATUSES.APPROVED,
  APPLICATION_STATUSES.REJECTED,
];
export const NON_ASSIGNABLE_APPLICATION_STATUSES = [
  APPLICATION_STATUSES.DRAFT,
  ...FINALIZED_APPLICATION_STATUSES,
];

export function normalizeApplicationStatus(status) {
  return String(status || '').trim().toLowerCase().replace(/\s+/g, '-');
}

export function isFinalizedApplication(application) {
  if (!application) return false;
  return [application.status, application.statusCanonical]
    .map(normalizeApplicationStatus)
    .some((status) => FINALIZED_APPLICATION_STATUSES.includes(status));
}

export function isAssignableApplication(application) {
  if (!application) return false;
  if (isFinalizedApplication(application)) return false;
  return [application.status, application.statusCanonical]
    .map(normalizeApplicationStatus)
    .every((status) => !NON_ASSIGNABLE_APPLICATION_STATUSES.includes(status));
}

export function getCompatibleAssignmentOfficers(application, officers = [], departments = []) {
  const activeDepartmentIds = new Set(
    departments
      .filter((department) => normalizeApplicationStatus(department.status) === 'active')
      .map((department) => department.id || String(department._id || '')),
  );
  const hasDepartmentDirectory = departments.length > 0;
  const applicationDepartmentId = application?.departmentId || '';

  return officers.filter((officer) => {
    if (officer.role !== 'officer') return false;
    if (normalizeApplicationStatus(officer.status ?? officer.accountStatus) !== 'active') return false;
    if (!officer.departmentId || !officer.department) return false;
    if (hasDepartmentDirectory && !activeDepartmentIds.has(officer.departmentId)) return false;
    if (applicationDepartmentId && officer.departmentId !== applicationDepartmentId) return false;
    return true;
  });
}
