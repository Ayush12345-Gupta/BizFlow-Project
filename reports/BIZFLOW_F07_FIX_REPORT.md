# BIZFLOW F-07 Fix Report

## Scope
F-07 only: Admin officer assignment dropdown incompatible with department checks.
No unrelated modules changed. No existing officer records/assignments modified. No migrations/seed scripts run.

## Investigation (root cause)
- Admin assignment UI: `bizflow-client/src/pages/admin/AdminApplicationDetails.jsx` loads the selected application, then loads active officers (`adminService.getUsers({ role: 'officer', status: 'active' })`) and departments (`adminService.getDepartments()`), and filters options with `getCompatibleAssignmentOfficers`.
- Officer dropdown component: the assignment `<select>` in `AdminApplicationDetails.jsx` (no separate component).
- Officer fetch API: client `getUsers` -> `GET /api/admin/users?role=officer&status=active` (`bizflow-client/src/services/adminService.js`, `bizflow-server/routes/adminRoutes.js`, `adminController.getUsers`). Backend returns active officer users with populated department name/id.
- Backend assignment/filtering logic: `PATCH /api/admin/applications/:id/assign` (`adminController.assignApplication`, admin-protected route). It validates admin auth/role, officer id/role/active status, officer has a valid active department, blocks draft/finalized assignment, enforces same department when application already has a department, and when application has no department assigns the officer and sets the application department to the officer's department.
- Department compatibility checks: frontend helper `bizflow-client/src/utils/applicationAssignment.js` required officer active + role officer + has department + officer department present in active departments directory + (if application has department) ids match.

**Why dropdown and backend disagreed:** the dropdown hid otherwise-eligible officers when the departments directory request failed/returned empty (`getDepartments().catch(() => [])`), because the helper treated "no active department directory entries" as "officer department not active". Backend assignment does not depend on the departments list endpoint; it validates the selected officer's populated active department directly. This produced an empty/incompatible dropdown while backend would accept the officer. The UI also did not clearly distinguish "application has no department" from "no matching department officer", and did not reset assign state when reloading/changing application.

## Files changed
- `bizflow-client/src/pages/admin/AdminApplicationDetails.jsx`
- `bizflow-client/src/utils/applicationAssignment.js`
- `bizflow-client/tests/application-assignment.test.mjs`
- `bizflow-server/tests/f07.test.js` (isolated regression test)
- `BIZFLOW_F07_FIX_REPORT.md`

## Dropdown and filtering changes
- Officer options are still limited to active officers with a valid department, and to the application's department when the application has one.
- If the application has no department, active officers with valid departments are shown; successful assignment uses existing backend behavior which sets the application department.
- Department-directory fetch failure no longer falsely empties the list; compatibility falls back to officer department data already returned by the users API (backend remains authoritative on submit).
- Dropdown displays officer name and department (`Name - Department`).
- Clear empty state messages:
  - application has department but no eligible officers: instructs admin to add/activate/assign an officer to that department.
  - application has no department: explains assignment can set department / or update department before assignment.
- Select is labeled/disabled during assignment and shows "No eligible officers available" when empty.
- Assignment state/errors/notices reset when application data is (re)loaded; page reload is keyed by `applicationId` so changing the selected application refreshes available officers.

## Backend validation changes
- No backend authorization/validation logic changed. Existing admin-only route protection and department/role/status/draft/finalized checks remain authoritative (`adminRoutes.js` + `adminController.assignApplication`).

## Test results
Isolated DB only (`bizflow_test` / configured test DB). Original `bizflow` DB not modified.

- Client unit tests: `cd bizflow-client && npm run test:unit` -> **PASS** (8/8).
  - covers finalized/non-assignable statuses, active matching-department officer, other department excluded, inactive officer excluded, officer without department excluded, application without department shows active valid-department officers, empty eligible list, department-directory failure fallback.
- Client build: `cd bizflow-client && npm run build` -> **PASS** (existing large-chunk warning only).
- Server F-07 regression: `cd bizflow-server && node --test tests/f07.test.js` -> **PASS** (1/1).
  - covers unauthorized request, non-admin forbidden, active officer other department rejected, inactive officer rejected, officer without department rejected, application without department assigned successfully (department set), successful assignment for matching eligible officer.
- Server full suite: `cd bizflow-server && npm test` -> **PASS** (74/74).

## Remaining issues
- No F-07 code defect remains identified.
- Pre-existing data issues noted by prior audits remain operational decisions (not modified): officers with missing/null departments in original data cannot be assigned until an admin assigns a valid active department; duplicate compliance record decision still pending. These are outside F-07 and were not auto-repaired.
