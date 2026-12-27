export const OFFICER_SLA_DAYS = 5;

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const TERMINAL_STATUSES = ['Approved', 'Rejected'];
const PRIORITY_VALUES = ['high', 'medium', 'normal'];

export function getOfficerSla(application, now = new Date()) {
  if (!application?.submittedAt || TERMINAL_STATUSES.includes(application.status)) {
    return { state: 'not-applicable', deadlineAt: null, remainingDays: null, label: 'Not applicable' };
  }
  const submittedAt = Date.parse(application.submittedAt);
  if (Number.isNaN(submittedAt)) {
    return { state: 'unknown', deadlineAt: null, remainingDays: null, label: 'Date unavailable' };
  }
  const deadlineAt = new Date(submittedAt + (OFFICER_SLA_DAYS * DAY_IN_MS));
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

export function getOfficerPriority(application, now = new Date()) {
  const storedPriority = String(application?.priority || '').toLowerCase();
  if (PRIORITY_VALUES.includes(storedPriority)) return storedPriority;
  const sla = getOfficerSla(application, now);
  if (sla.state === 'overdue' || sla.state === 'approaching') return 'high';
  if (sla.remainingDays !== null && sla.remainingDays <= 3) return 'medium';
  return 'normal';
}

const STATE_ORDER = { overdue: 0, approaching: 1, 'on-track': 2, unknown: 3, 'not-applicable': 4 };
const PRIORITY_ORDER = { high: 0, medium: 1, normal: 2 };

function timestamp(value) {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function compareOfficerUrgency(left, right, now = new Date()) {
  const leftSla = getOfficerSla(left, now);
  const rightSla = getOfficerSla(right, now);
  return (STATE_ORDER[leftSla.state] ?? 9) - (STATE_ORDER[rightSla.state] ?? 9)
    || (PRIORITY_ORDER[getOfficerPriority(left, now)] ?? 9) - (PRIORITY_ORDER[getOfficerPriority(right, now)] ?? 9)
    || (leftSla.deadlineAt?.getTime() || Infinity) - (rightSla.deadlineAt?.getTime() || Infinity);
}

export function compareOfficerDeadline(left, right, now = new Date()) {
  const leftDeadline = getOfficerSla(left, now).deadlineAt?.getTime() || Infinity;
  const rightDeadline = getOfficerSla(right, now).deadlineAt?.getTime() || Infinity;
  return leftDeadline - rightDeadline;
}

export function compareTimestamp(field, direction) {
  return (left, right) => direction * (timestamp(left?.[field]) - timestamp(right?.[field]));
}
