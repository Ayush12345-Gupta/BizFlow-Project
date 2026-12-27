# BizFlow Audit Finding F-09 Fix Report

## Scope
F-09 only: Approval deactivation breaks compliance renewal for existing businesses.
No unrelated modules changed. No historical compliance records, notifications, or approval history deleted. No migrations or seed scripts run. Original `bizflow` database untouched; approvals are never automatically reactivated.

## Investigation (root cause)
- Approval catalogue model: `bizflow-server/models/ApprovalCatalogue.js` — `status` enum `['potential', 'verify', 'information', 'inactive']`.
- Approval deactivation: `bizflow-server/controllers/approvalController.js` soft-deactivates via `approval.status = 'inactive'` (destroy replaced by deactivation to preserve linked records).
- Compliance renewal controllers/services:
  - `bizflow-server/controllers/applicationController.js` — `createApplication` and `updateApplication`.
  - `bizflow-server/services/applicationService.js` — `resolveComplianceLink`, `resolveComplianceTarget`, `createComplianceForApprovedApplication`, `RENEWAL_PURPOSE`.
  - `bizflow-server/controllers/officerController.js` — approval transition calls `createComplianceForApprovedApplication` (extends the linked compliance record, preserves history).

**Root cause:** Both `createApplication` and `updateApplication` rejected **any** inactive approval with `404 "Approval entry is not available."` (`applicationController.js`):
```js
if (!approval || approval.status === 'inactive') {
  res.status(404);
  throw new Error('Approval entry is not available.');
}
```
The approval listing already hides inactive approvals from **new** applications, but the direct create-by-ID path had no exception for **renewals**. So when an approval catalogue entry was later deactivated, an existing business could not create a renewal draft linked to its existing compliance record — the draft was rejected before the compliance-record link could even be validated. This broke renewal of existing obligations tied to deactivated approvals.

## Files changed
- `bizflow-server/controllers/applicationController.js`
- `bizflow-server/tests/api.test.js` — 8 new F-09 regression tests + updated the pre-existing test that asserted the old (now-changed) behavior.
- `BIZFLOW_F09_FIX_REPORT.md` — this report.

## Changes implemented
### `createApplication`
1. Moved the `renewalRequested` computation **before** the availability check.
2. Inactive approvals are still rejected for **new** (non-renewal) applications — `404 "Approval entry is not available."` — so inactive approvals are not offered for new applications.
3. Inactive approvals are **allowed for renewals** when the request supplies a `complianceRecordId` that resolves via `resolveComplianceLink` to a record belonging to this `business + approval`. The approval's `status` is left unchanged (no reactivation).
4. Added a renewal expiry guard: if the linked compliance record's `expiryDate` is in the past, the draft is rejected with `409 "This compliance record has expired and cannot be renewed."` (expiry/ownership/document/authorization checks are not bypassed).
5. Active-approval renewals keep the original legacy behavior: an explicit `complianceRecordId` is optional at draft time (resolved later at approval time) but, if supplied, is validated for ownership/link and expiry.

### `updateApplication`
1. Same inactive-approval renewal exception when `approvalId` is changed to a deactivated approval.
2. Expiry guard added when a `complianceRecordId` is supplied during a renewal update.

### Preserved behavior
- Existing compliance records linked to deactivated approvals are preserved (never deleted or modified by the deactivation path).
- Approval/compliance history is preserved and extended (not replaced) on legitimate renewal.
- Approval status is never changed/reactivated automatically.
- Unauthorized renewal attempts (different business owner) still receive `403` via the existing ownership check.
- Draft / finalised / cross-department / inactive-officer assignment rules are untouched.

## Regression tests
Isolated test database (`bizflow_test`). Original `bizflow` database not modified.

- `cd bizflow-server && npm test` → **87 passed / 0 failed**.
  - 74 pre-existing tests still pass (no regression).
  - 5 F-08 tests (from prior finding) still pass.
  - 8 new F-09 regression tests pass:
    1. `F-09 new application using an active approval is allowed`
    2. `F-09 new application using an inactive approval is rejected`
    3. `F-09 renewal using an active approval is allowed`
    4. `F-09 renewal using a deactivated approval is allowed without reactivating the approval`
    5. `F-09 renewal using an expired compliance record is rejected`
    6. `F-09 unauthorized renewal attempt is rejected`
    7. `F-09 renewal history is preserved across renewal approval`
    8. `F-09 repeated approval of an already-renewed application does not extend again`
- Coverage exercised: new application (active/inactive approval), renewal (active/deactivated approval), expired compliance record, unauthorized renewal, renewal history preservation, idempotent/no double extension, approval not reactivated.

## Remaining policy decisions
- **Expiry policy:** I added a draft-time expiry block (expired compliance record → `409`). The approval-time extension (`createComplianceForApprovedApplication`) does not independently re-check expiry. If the product intends a different renewal window (e.g., renew only within N days before expiry), that is a separate policy decision not codified here.
- **Already-renewed protection:** Enforced at approval time via idempotency in `createComplianceForApprovedApplication` (a second approval of the same renewal does not extend again / duplicate history). Draft-time re-submission of an already-renewed record is not separately blocked; it is caught at approval.
- **Compliance listing UI:** `getComplianceRecords` does not compute an "expired" status; exposing expiry-driven renewal eligibility in the UI is a frontend concern outside this fix.
