import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCompatibleAssignmentOfficers,
  isAssignableApplication,
  isFinalizedApplication,
} from '../src/utils/applicationAssignment.js';

test('finalized API statuses hide assignment regardless of slug or canonical casing', () => {
  for (const application of [
    { status: 'approved', statusCanonical: 'Approved' },
    { status: 'rejected', statusCanonical: 'Rejected' },
    { status: 'Approved' },
    { statusCanonical: 'Rejected' },
  ]) {
    assert.equal(isFinalizedApplication(application), true);
    assert.equal(isAssignableApplication(application), false);
  }
});

test('submitted applications remain assignable while drafts do not', () => {
  assert.equal(isAssignableApplication({ status: 'submitted', statusCanonical: 'Submitted' }), true);
  assert.equal(isAssignableApplication({ status: 'draft', statusCanonical: 'Draft' }), false);
});

test('officer choices require an active compatible department and active officer account', () => {
  const application = { departmentId: 'department-a' };
  const departments = [
    { id: 'department-a', status: 'active' },
    { id: 'department-b', status: 'active' },
    { id: 'department-c', status: 'inactive' },
  ];
  const officers = [
    { id: 'eligible', role: 'officer', status: 'active', departmentId: 'department-a', department: 'A' },
    { id: 'wrong-department', role: 'officer', status: 'active', departmentId: 'department-b', department: 'B' },
    { id: 'inactive-department', role: 'officer', status: 'active', departmentId: 'department-c', department: 'C' },
    { id: 'inactive-officer', role: 'officer', status: 'inactive', departmentId: 'department-a', department: 'A' },
    { id: 'business-user', role: 'business', status: 'active', departmentId: 'department-a', department: 'A' },
    { id: 'departmentless', role: 'officer', status: 'active', department: '' },
  ];

  assert.deepEqual(
    getCompatibleAssignmentOfficers(application, officers, departments).map(({ id }) => id),
    ['eligible'],
  );
});

test('applications without a department show active officers with a valid department', () => {
  const application = { departmentId: '' };
  const departments = [
    { id: 'department-a', status: 'active' },
    { id: 'department-c', status: 'inactive' },
  ];
  const officers = [
    { id: 'a', role: 'officer', status: 'active', departmentId: 'department-a', department: 'A' },
    { id: 'inactive-dept', role: 'officer', status: 'active', departmentId: 'department-c', department: 'C' },
    { id: 'no-dept', role: 'officer', status: 'active', departmentId: '', department: '' },
  ];

  assert.deepEqual(
    getCompatibleAssignmentOfficers(application, officers, departments).map(({ id }) => id),
    ['a'],
  );
});

test('department directory fetch failure does not hide otherwise eligible officers', () => {
  const application = { departmentId: 'department-a', department: 'A' };
  const officers = [
    { id: 'eligible', role: 'officer', status: 'active', departmentId: 'department-a', department: 'A' },
    { id: 'wrong-department', role: 'officer', status: 'active', departmentId: 'department-b', department: 'B' },
    { id: 'inactive-officer', role: 'officer', status: 'inactive', departmentId: 'department-a', department: 'A' },
  ];

  assert.deepEqual(
    getCompatibleAssignmentOfficers(application, officers, []).map(({ id }) => id),
    ['eligible'],
  );
});
