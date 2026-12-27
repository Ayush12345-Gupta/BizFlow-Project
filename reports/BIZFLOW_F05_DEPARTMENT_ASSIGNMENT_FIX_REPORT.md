# BizFlow Audit Finding F-05 — Active Officer Department Assignment Fix Report

**Scope:** Backend enforcement for active officers with missing, invalid, or inactive department assignments, plus isolated regression coverage.

**Database safety:** Original MongoDB `bizflow` remained strictly read-only. No users, departments, applications, or compliance records were created, updated, deleted, auto-assigned, migrated, or seeded. All tests ran against the isolated `bizflow_test` database (`tests/api.test.js:9`).

---

## 1. Original Database Findings (Read-Only)

| Finding | `_id` | Role | `accountStatus` | `department` |
| --- | --- | --- | --- | --- |
| Active officer without department | `6b2ac2dac83fd07f8ed7bf73` | `officer` | `active` | `null` |
| Inactive officer without department | `6b2a387049ff8177e0c7cc06` | `officer` | `inactive` | `null` |

- No dangling/invalid `User.department` ObjectId references were found.
- Counts after verification matched the pre-change baseline: `users: 27`, `departments: 9`, `applications: 17`, `compliancerecords: 7`, `auditlogs: 289`.
- Legacy record `6b2ac2dac83fd07f8ed7bf73` still has `department: null`; no department was guessed or assigned without approval.

## 2. Model / Controller Findings

- `bizflow-server/models/User.js`: `department` is a nullable ObjectId ref `Department`; `accountStatus` enum `active|inactive` (default `active`); `role` enum `business|officer|admin` (default `business`).
- `bizflow-server/models/Department.js`: `status` enum `active|inactive` (default `active`); `assignedOfficers` array of `User` refs.
- `bizflow-server/controllers/adminController.js`:
  - `updateDepartment` (`470-561`) already rejects removing active officers from a department (`400` "Deactivate or reassign active officers before removing them from this department: ...") and only clears `department: null` for removed inactive officers.
  - `updateUserStatus` (`398-400`) delegates to `updateUser`.
  - Gaps before the fix: clearing an active officer's department or reactivating a departmentless officer was accepted; unknown/inactive departments were accepted in some paths; `assignApplication` did not explicitly reject an inactive officer department; `deleteDepartment` did not have an explicit active-officer guard.

## 3. Backend Changes

File: `C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server\controllers\adminController.js`

- Added `resolveActiveDepartment(value)` (`42`) and `assertActiveOfficerDepartment(user, res)` (`48`).
  - `resolveActiveDepartment` returns `null` for unknown or `status: 'inactive'` departments.
  - `assertActiveOfficerDepartment` rejects active officers with missing/invalid/inactive departments with `400` "Select a valid active department before activating or updating an officer account."
- `createUser` (`149`):
  - Rejects department on `business` accounts with `400` "Department can only be assigned to officer or admin accounts."
  - Requires an existing active department for `officer`; `400` "Selected department is not available." for unknown/inactive; `400` "Select a department for the officer account." when omitted.
- `updateUser` (`228`) and `updateUserStatus` (`398`):
  - `requestedDepartment` uses `resolveActiveDepartment`; unknown/inactive returns `400` "Selected department is not available."
  - Promoting a user to officer falls back only to an active department; otherwise `400` "Select a department for the officer account."
  - Calls `await assertActiveOfficerDepartment(target, res)` before save, covering both `/api/admin/users/:id` and `/api/admin/users/:id/status`.
- `assignApplication` (`991`):
  - Populates `department` with `'departmentName status'`.
  - Rejects missing/dangling/inactive officer department with `400` "Selected officer has no valid active department assigned."
  - Rejects inactive `departmentId` with `400` "Selected department is not available."
- `deleteDepartment` (`563`):
  - Counts active officers assigned to the department and blocks deletion with `409` "This department has active officers assigned and cannot be deleted. Reassign or deactivate them first."

No existing legitimate officer permissions were removed; `authController.updateProfile` was left unchanged.

## 4. Regression Tests

File: `C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server\tests\api.test.js`

- Updated `role invariants block department on business accounts and departmentless active officers` (`~4875`) to expect `400` when clearing an active officer's department, verify the stored department is unchanged, then deactivate, clear while inactive, block reactivation without a department, and allow reactivation with a valid department.
- Added `test('F-05: active officer department invariant on creation, activation and deactivation', ...)` (`5015`): covers valid/invalid/missing/inactive department on creation, direct legacy active officer with `department: null`, blocked designation change, recovery via department assignment, deactivation login check (`403` deactivated), clearing while inactive, blocked `/status` and generic PATCH reactivation without a valid department, and successful reactivation with a valid department.
- Added `test('F-05: assignment and department deletion enforce valid active officer departments', ...)` (`5147`): covers valid assignment, null-department officer, dangling department ObjectId, inactive department officer, inactive `departmentId`, `409` on deleting a department with active officers, and `200` on deleting an unused department.

## 5. Verification

- Command: `npm test` in `C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server`.
- Result: `74` tests, `74` pass, `0` fail (including both new F-05 tests and the updated role-invariants test).
- Isolated test database verified by `test suite is connected to an isolated test database`.
- Original `bizflow` database re-queried read-only; `6b2ac2dac83fd07f8ed7bf73` remains `department: null` and no records were modified.

## 6. Remaining Decision / Operational Note

- Legacy active officer `6b2ac2dac83fd07f8ed7bf73` still requires an explicit approved department decision or deactivation through the Admin UI; no automatic repair was performed.
- Legacy inactive officer `6b2a387049ff8177e0c7cc06` was left unchanged; reactivation now requires an active department.
- Deactivating a department (`PUT /api/admin/departments/:id` with `status: 'inactive'`) remains allowed by existing behavior/tests; affected active officers cannot be assigned applications or updated until given a valid active department.
