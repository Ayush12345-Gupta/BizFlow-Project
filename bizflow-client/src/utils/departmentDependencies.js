export const DEPARTMENT_DELETE_BLOCKED_MESSAGE = 'This department cannot be deleted while it is linked to approvals, applications, officers, or workflows.';

function normalizeName(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeId(value) {
  return value === undefined || value === null ? '' : String(value).trim();
}

function matchesReference(reference, departmentId, departmentNameKey) {
  if (reference === undefined || reference === null || reference === '') return false;
  if (typeof reference === 'object') {
    const referenceId = normalizeId(reference.id ?? reference._id);
    if (referenceId && departmentId && referenceId === departmentId) return true;
    return Boolean(departmentNameKey) && normalizeName(reference.name ?? reference.departmentName) === departmentNameKey;
  }
  const text = String(reference).trim();
  if (!text) return false;
  if (departmentId && text === departmentId) return true;
  return Boolean(departmentNameKey) && normalizeName(text) === departmentNameKey;
}

function recordMatchesDepartment(record, departmentId, departmentNameKey) {
  if (!record || typeof record !== 'object') return false;
  if (matchesReference(record.departmentId, departmentId, departmentNameKey)) return true;
  return matchesReference(record.department, departmentId, departmentNameKey);
}

export function getDepartmentDependencies(department, { approvals = [], applications = [], users = [], workflows = [] } = {}) {
  const departmentId = normalizeId(department?.id);
  const departmentNameKey = normalizeName(department?.name ?? department?.departmentName);

  const approvalCount = (Array.isArray(approvals) ? approvals : [])
    .filter((approval) => recordMatchesDepartment(approval, departmentId, departmentNameKey))
    .length;

  const applicationCount = (Array.isArray(applications) ? applications : [])
    .filter((application) => recordMatchesDepartment(application, departmentId, departmentNameKey))
    .length;

  const officerIds = new Set();
  for (const id of Array.isArray(department?.officerIds) ? department.officerIds : []) {
    const normalized = normalizeId(id);
    if (normalized) officerIds.add(normalized);
  }
  for (const officer of Array.isArray(department?.assignedOfficers) ? department.assignedOfficers : []) {
    const id = officer && typeof officer === 'object' ? officer.id ?? officer._id : officer;
    const normalized = normalizeId(id);
    if (normalized) officerIds.add(normalized);
  }
  for (const user of Array.isArray(users) ? users : []) {
    if (!recordMatchesDepartment(user, departmentId, departmentNameKey)) continue;
    const id = normalizeId(user?.id ?? user?.userId ?? user?._id);
    if (id) officerIds.add(id);
  }

  let workflowStageCount = 0;
  for (const workflow of Array.isArray(workflows) ? workflows : []) {
    const stages = Array.isArray(workflow?.stages) ? workflow.stages : [];
    for (const stage of stages) {
      const reference = stage?.department ?? stage?.departmentId;
      if (matchesReference(reference, departmentId, departmentNameKey)) workflowStageCount += 1;
    }
  }

  return {
    approvals: approvalCount,
    applications: applicationCount,
    officers: officerIds.size,
    workflows: workflowStageCount,
  };
}

export function getDepartmentDependencyTotal(dependencies) {
  return Object.values(dependencies || {}).reduce((total, count) => total + (Number(count) || 0), 0);
}

export function hasDepartmentDependencies(dependencies) {
  return getDepartmentDependencyTotal(dependencies) > 0;
}
