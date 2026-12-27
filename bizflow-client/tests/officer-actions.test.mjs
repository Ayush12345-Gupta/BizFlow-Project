import test from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableOfficerActionStatuses } from '../src/utils/officerActions.js';

test('officer review actions match the backend transition rules', () => {
  assert.deepEqual(getAvailableOfficerActionStatuses('submitted'), [
    'under-review',
    'action-required',
    'approved',
    'rejected',
  ]);
  assert.deepEqual(getAvailableOfficerActionStatuses('under-review'), [
    'action-required',
    'approved',
    'rejected',
  ]);
  assert.deepEqual(getAvailableOfficerActionStatuses('action-required'), [
    'under-review',
    'approved',
    'rejected',
  ]);
  assert.deepEqual(getAvailableOfficerActionStatuses('approved'), []);
  assert.deepEqual(getAvailableOfficerActionStatuses('rejected'), []);
  assert.deepEqual(getAvailableOfficerActionStatuses('unknown'), []);
});
