const ACTIONS_BY_STATUS = {
  submitted: ['under-review', 'action-required', 'approved', 'rejected'],
  'under-review': ['action-required', 'approved', 'rejected'],
  'action-required': ['under-review', 'approved', 'rejected'],
  approved: [],
  rejected: [],
};

export function getAvailableOfficerActionStatuses(status) {
  return [...(ACTIONS_BY_STATUS[status] || [])];
}
