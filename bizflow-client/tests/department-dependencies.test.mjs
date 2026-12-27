import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEPARTMENT_DELETE_BLOCKED_MESSAGE,
  getDepartmentDependencies,
  getDepartmentDependencyTotal,
  hasDepartmentDependencies,
} from '../src/utils/departmentDependencies.js';

test('protected department dependency counts match references by id and name', () => {
  const department = {
    id: 'dept-1',
    name: 'Labour Department (Demo)',
    officerIds: ['officer-1'],
    assignedOfficers: [{ id: 'officer-1' }, { id: 'officer-stale' }],
  };

  const dependencies = getDepartmentDependencies(department, {
    approvals: [
      { id: 'a1', departmentId: 'dept-1', department: 'Different Name' },
      { id: 'a2', departmentId: 'other', department: '  labour department (demo) ' },
      { id: 'a3', departmentId: 'other', department: 'Other Department' },
    ],
    applications: [
      { id: 'p1', departmentId: 'dept-1', department: 'Labour Department (Demo)' },
      { id: 'p2', departmentId: 'other', department: 'LABOUR DEPARTMENT (DEMO)' },
      { id: 'p3', departmentId: 'other', department: 'Other Department' },
    ],
    users: [
      { id: 'officer-1', role: 'officer', departmentId: 'dept-1', department: 'Labour Department (Demo)' },
      { id: 'officer-2', role: 'officer', departmentId: 'other', department: 'Labour Department (Demo)' },
      { id: 'business-1', role: 'business', departmentId: 'other', department: 'Other Department' },
    ],
    workflows: [
      { id: 'w1', stages: [{ name: 'Review', department: 'Labour Department (Demo)' }, { name: 'Other', department: 'Other Department' }] },
      { id: 'w2', stages: [{ name: 'Second', department: ' dept-1 ' }] },
    ],
  });

  assert.deepEqual(dependencies, {
    approvals: 2,
    applications: 2,
    officers: 3,
    workflows: 2,
  });
  assert.equal(getDepartmentDependencyTotal(dependencies), 9);
  assert.equal(hasDepartmentDependencies(dependencies), true);
  assert.match(DEPARTMENT_DELETE_BLOCKED_MESSAGE, /approvals, applications, officers, or workflows/);
});

test('unused department reports zero dependencies and missing data is handled safely', () => {
  const unusedDependencies = getDepartmentDependencies(
    { id: 'dept-unused', name: 'Unused Department' },
    {
      approvals: [{ id: 'a1', departmentId: 'other', department: 'Other Department' }, null, {}],
      applications: [{ id: 'p1', department: 'Other Department' }],
      users: [{ id: 'u1', role: 'officer', departmentId: 'other', department: 'Other Department' }, null],
      workflows: [{ id: 'w1', stages: [{ department: 'Other Department' }] }, { id: 'w2' }, null],
    },
  );

  assert.deepEqual(unusedDependencies, {
    approvals: 0,
    applications: 0,
    officers: 0,
    workflows: 0,
  });
  assert.equal(getDepartmentDependencyTotal(unusedDependencies), 0);
  assert.equal(hasDepartmentDependencies(unusedDependencies), false);

  assert.deepEqual(
    getDepartmentDependencies({ id: 'x', name: 'X' }),
    { approvals: 0, applications: 0, officers: 0, workflows: 0 },
  );
  assert.deepEqual(
    getDepartmentDependencies(null, { approvals: null, applications: null, users: null, workflows: null }),
    { approvals: 0, applications: 0, officers: 0, workflows: 0 },
  );
  assert.equal(getDepartmentDependencyTotal(null), 0);
  assert.equal(hasDepartmentDependencies(null), false);
});
