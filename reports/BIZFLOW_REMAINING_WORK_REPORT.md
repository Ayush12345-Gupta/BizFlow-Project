# BIZFLOW — Remaining Work & Production Readiness Report

**Date:** 2026-12-26  
**Scope:** Verification of prior audit/fix reports (`BIZFLOW_COMPLETE_AUDIT_REPORT.md`, `BIZFLOW_FINAL_QA_REPORT.md`, `BIZFLOW_F05_DEPARTMENT_ASSIGNMENT_FIX_REPORT.md`–`BIZFLOW_F09_FIX_REPORT.md`, `BIZFLOW_COMPLIANCE_DUPLICATE_INVESTIGATION.md`), remediation of confirmed remaining source-code and deployment findings, regression testing, and production readiness assessment.  
**Note on requested reports:** `BIZFLOW_COMPLETE_ERROR_AUDIT.md` and `BIZFLOW_F10_FIX_REPORT.md` are not present in the workspace; F-10 implementation and tests were verified directly in source code.  
**Git status:** Workspace root is not initialized as a Git repository (`fatal: not a git repository`). No commits or pushes were performed.  
**Database safety:** Original MongoDB `bizflow` database was accessed **read-only only** for count verification. No records were created, updated, deleted, merged, migrated, or seeded. No backup files were deleted.

---

## 1. Executive Summary

| Check | Result |
|---|---|
| Backend test suite (`bizflow-server`, `npm test`, isolated `bizflow_test`) | **101 passed / 0 failed / 0 skipped** |
| Frontend unit tests (`bizflow-client`, `npm run test:unit`) | **10 passed / 0 failed / 0 skipped** |
| Frontend production build (`bizflow-client`, `npm run build`) | **PASS** — **zero chunk-size warnings** (`index` JS reduced from ~1.03 MB to **307.73 kB / 97.92 kB gzip**) |
| Browser E2E suites (`tests/*.e2e.mjs`) | **Not re-run in this pass** (requires isolated `bizflow_e2e` server + Vite proxy) |
| Original `bizflow` database counts | **Unchanged** (verified read-only) |
| Backups directory (`bizflow-server/backups/`) | **Preserved** (not deleted; ignored by `.gitignore`) |

Most findings listed in `BIZFLOW_FINAL_QA_REPORT.md` were already implemented in the current source tree beyond what the individual fix reports covered. This pass verified the **actual implementation** of every finding rather than trusting reports, fixed **all remaining confirmed safe source-code and deployment gaps**, resolved **one pre-existing backend test regression** uncovered by the full suite, added **9 targeted regression tests** (7 backend, 2 frontend), and added a **GitHub Actions CI workflow**.

---

## 2. Previously Completed Findings (Verified in Actual Source)

| ID | Summary | Verification Evidence | Status |
|---|---|---|---|
| **F-03** | `.gitignore` missing `backups/` | Both root `.gitignore` and `bizflow-server/.gitignore` contain `backups/`. *(Existing files still on disk — see §10.)* | **Fixed and verified** (code); relocation **Requires manual decision** |
| **F-04** | Admin peer email/password modification | `adminController.js:245-251` blocks changing another admin's email/password (`403`); `ManageUsers.jsx` enforces and hides reset UI for admins. Tested in `api.test.js:4612`. | **Fixed and verified** |
| **F-05** | Active officer department invariant | `adminController.js` (`resolveActiveDepartment`, `assertActiveOfficerDepartment`, `createUser`, `updateUser`, `deleteDepartment`, `assignApplication`). Tested in `api.test.js:4993, 5133, 5266`. *(Legacy DB records D-11/D-12 untouched.)* | **Fixed and verified** (code); DB records **Requires manual decision** |
| **F-06** | Finalized status casing in admin details | `AdminApplicationDetails.jsx:121-122, 252-254` + `utils/applicationAssignment.js`. Tested in `application-assignment.test.mjs`. | **Fixed and verified** |
| **F-07** | Officer assignment dropdown department filtering | `AdminApplicationDetails.jsx:54-66, 259-264` + `utils/applicationAssignment.js` (including directory-failure fallback). | **Fixed and verified** |
| **F-08** | Repeated/concurrent assignment idempotency | `adminController.js:1063-1121` uses `$or` change-guarded atomic `findOneAndUpdate`. Tested in `api.test.js:5461-5590`. | **Fixed and verified** |
| **F-10** | Approval form fields use business category | `applicationsDemoData.js:69, 160-166`, `NewApplication.jsx:176-179`. Backend tested in `api.test.js:6052-6284`; frontend unit test added this pass. | **Fixed and verified** |
| **F-12** | Documents Replace/Delete action gating | `Documents.jsx:472-495, 687-693`, `utils/documentPermissions.js`, `serialize.js:156`. Unit test added this pass. | **Fixed and verified** |
| **F-13** | Non-renewal carrying compliance link guard | `applicationService.js:223-234, 321-325, 370-374`. Tested in `api.test.js:4579-4592`. | **Fixed and verified** |
| **F-14** | Workflow auto-routing | Labelled explicitly as configuration templates in `ManageWorkflows.jsx:109` (auto-routing not enabled). | **Requires manual decision** (product choice) |
| **F-15** | Reports/Audit date filters & Audit pagination | `adminController.js:1153-1261` (`parseDateRangeQuery`, `parsePagination`), `Reports.jsx`, `AuditLogs.jsx`. Tested in `api.test.js:4930`. Redundant layout fetch removed this pass. | **Fixed and verified** |
| **F-17** | Header search dead pages | `SEARCHABLE_PATHS` implemented in `Header.jsx`, `AdminHeader.jsx`, `OfficerHeader.jsx`; every listed page consumes `searchTerm`. | **Fixed and verified** |
| **F-18** | Admin document preview/download UI | `AdminApplicationDetails.jsx:128-169, 282-285, 343-359` uses authenticated blob URLs with cleanup/revoke. | **Fixed and verified** |
| **F-19** | Modal focus trap & restoration | `hooks/useModalFocusTrap.js` wired into `Modal.jsx`, `AdminModal.jsx`, and `Documents.jsx` local modal. | **Fixed and verified** |
| **F-20** | Business type/state/contact validation | `businessController.js:12-31, 77-85`. Tested in `api.test.js:4685`. | **Fixed and verified** |
| **F-21** | Notification unread count truncation & avatars | `notificationController.js:18-40` computes unread counts independently via `countDocuments`; `adminController.js:142` selects `-avatarDataUrl`. Tested in `api.test.js:4964`. | **Fixed and verified** |
| **F-25** | AdminHeader titles for applications routes | `AdminHeader.jsx:22, 35-36` handles `/admin/applications` and `/admin/applications/:id`. | **Fixed and verified** |
| **F-26** | Post-login redirect preserves deep link | `Login.jsx:13-22` validates same-role `location.state.from`. | **Fixed and verified** |
| **F-27** | Dead Terms and Conditions link | `Register.jsx:171, 192-198` opens an accessible modal. | **Fixed and verified** |
| **F-28** | Forgot-password static placeholder | `ForgotPassword.jsx` honestly states email reset is disabled and directs users to an administrator. | **Fixed and verified** |
| **F-30** | Admin password reset UI for non-admins | `ManageUsers.jsx:142` exposes optional reset password for non-admin accounts only. | **Fixed and verified** |
| **F-31** | Approval catalogue missing fields | `ManageApprovals.jsx:192-193` exposes `estimatedProcessingDays` and `renewalInformation`. *(Category rename/edit remains optional/not implemented.)* | **Fixed and verified** (approval fields) |
| **F-33** | Department assigned to business user | `adminController.js:182-185, 343-346` rejects department assignment on business accounts. Tested in `api.test.js:4993`. | **Fixed and verified** |
| **F-36** | Duplicate `modal-title` IDs | `Modal.jsx:5, 13, 22` uses React `useId()`. *(Playwright console warning assertions still recommended.)* | **Fixed and verified** (IDs); E2E console checks **Not fully tested** |
| **F-37** | Dead placeholders / demo arrays | `BusinessPlaceholder.jsx`, `AdminPlaceholder.jsx`, `DEMO_APPROVALS`, `DEMO_DOCUMENT_SEED`, `DEMO_COMPLIANCE_RECORDS` are already absent from source. `approvalService.getApproval` is now actively used by the F-09 fix. | **Fixed and verified** |
| **F-38** | Workflow officer–dept compatibility & inactive dept | `adminController.js:723-725, 744-746`, `ManageWorkflows.jsx:27-30, 131`. Tested in `api.test.js:5061`. | **Fixed and verified** |
| **D-01** | `TRUST_PROXY` defaults to `1` in prod | `config/env.js:41-50` defaults to `0` when unset. Tested in `api.test.js:5114`. | **Fixed and verified** |
| **D-03** | Static health endpoint | `server.js:79-87` checks `mongoose.connection.readyState === 1` and returns `503` degraded otherwise. Regression test added this pass. | **Fixed and verified** |

---

## 3. Findings Fixed in This Task (Root Causes & Exact Changes)

| ID | Root Cause | Fix Applied | Exact Files Modified | Status |
|---|---|---|---|---|
| **F-09** (UI + API gap) | Backend already allowed renewing a deactivated approval, but `GET /api/approvals/:id` blocked non-admins from reading inactive approvals and `Compliance.jsx` blocked starting a renewal if the approval was missing from the active catalogue. | Added scoped `?complianceRecordId=<id>` support to `getApprovalById` (allows fetching an inactive approval **only** if the business owner owns a matching `ComplianceRecord` linking that `{business, approval}`). Updated `approvalService.getApproval` to accept query params, `Compliance.jsx` to allow renewal when linked approval/business exist and record is not expired, and `NewApplication.jsx` to fetch the deactivated approval for renewal prefill with a clear "renewal only" notice. | `bizflow-server/controllers/approvalController.js`, `bizflow-client/src/services/approvalService.js`, `bizflow-client/src/pages/business/Compliance.jsx`, `bizflow-client/src/pages/business/NewApplication.jsx` | **Fixed and verified** (API + unit/build); browser E2E **Fixed but not fully tested** |
| **F-10** (pre-existing regression on test #28) | `getValidApprovalFieldIds` used a strict allow-list that stripped non-approval-specific custom/legacy keys (causing `application updates merge partial applicant and formValues details` to fail with `undefined !== 'keep'`). | Replaced with `filterFormValuesForApproval`, which strips only **foreign approval-specific fields** (plus `__proto__`, `constructor`, `prototype`) while preserving common, applicant, metadata, and custom/legacy fields. | `bizflow-server/controllers/applicationController.js` | **Fixed and verified** |
| **F-11** (submit edge case) | `submitApplication` did not re-verify `categoryMatchesApproval` in case a business's category was changed after draft creation. | Added category compatibility check inside `submitApplication` before transitioning status (`400`). | `bizflow-server/controllers/applicationController.js` | **Fixed and verified** |
| **F-15** (minor cleanup) | `DashboardLayout.jsx` still fetched `adminService.getAuditLogs({ limit: 300 })` on `/admin/audit-logs`, even though `AuditLogs.jsx` now fetches its own paginated, date-filtered logs directly. | Removed the redundant 300-row fetch from `DashboardLayout.jsx`. | `bizflow-client/src/components/layout/DashboardLayout.jsx` | **Fixed and verified** |
| **F-34** (officer portal draft filter) | While `GET /api/applications` blocked `?status=draft` for officers, `GET /api/officer/applications` (`officerController.getOfficerApplications`) still overwrote `baseFilter.status` with `Draft`, exposing legacy assigned drafts. | Added the identical Draft-blocking guard to `officerController.getOfficerApplications`, returning `{ applications: [], total: 0, page: 1, pages: 1 }`. | `bizflow-server/controllers/officerController.js` | **Fixed and verified** |
| **F-35** (concurrency races + deprecation) | `submitApplication` and `officerController.updateApplicationStatus` used read-modify-save, allowing concurrent requests to duplicate history/timeline/remarks/activity/notifications/audit events. `assignApplication` also emitted a Mongoose `{ new: true }` deprecation option. | Converted both `submitApplication` and `updateApplicationStatus` to atomic status-guarded `Application.findOneAndUpdate(..., { returnDocument: 'after', arrayFilters })` returning `409 Conflict` when a concurrent transition already updated the record. Updated `assignApplication` to `{ returnDocument: 'after' }`. | `bizflow-server/controllers/applicationController.js`, `bizflow-server/controllers/officerController.js`, `bizflow-server/controllers/adminController.js` | **Fixed and verified** |
| **Upload partial failure** | `uploadApplicationDocuments` set `req.uploadCommitted = true` before the file loop, risking orphaned DB records/files if a mid-loop write failed. | Wrapped the loop in `try/catch` to roll back already-created `Document` records, pull them from `Application.documents`, and unlink their files before rethrowing; set `req.uploadCommitted = true` only after all files succeed. | `bizflow-server/controllers/applicationController.js` | **Fixed and verified** |
| **D-02** (durable upload warning) | Production startup gave no signal when `UPLOAD_DIR` was unset or relative. | Added a non-blocking production startup warning in `startServer()` when `NODE_ENV === 'production'` and `UPLOAD_DIR` is unset or not an absolute path. | `bizflow-server/server.js` | **Fixed and verified** (code); production volume **Requires manual decision** |
| **D-04** (route-level lazy loading) | `AppRoutes.jsx` eagerly imported all pages, bundling Recharts and all three portals into a ~1.03 MB main chunk. | Converted all route pages to `React.lazy` wrapped in `<Suspense>` with a plain-CSS loading fallback. Initial `index` bundle dropped to **307.73 kB (97.92 kB gzip)** with **zero chunk warnings**. | `bizflow-client/src/routes/AppRoutes.jsx` | **Fixed and verified** |
| **D-05** (CI workflow) | No GitHub Actions CI workflow existed in `.github/workflows/`. | Added `.github/workflows/ci.yml` running backend tests against an isolated `bizflow_ci_test` MongoDB 7 service container, plus frontend unit tests and production build. | `.github/workflows/ci.yml` | **Fixed but not fully tested** (needs GitHub push to execute in Actions) |
| **F-22 / T-01–T-05** (missing tests) | Lacked regression tests for F-09 scoped fetch, F-11 category drift on submit, F-34 officer portal draft filter, F-35 concurrent submit/approve, `/api/officer/dashboard`, D-03 `503` degraded health, F-10 helper, and F-12 helper. | Added 7 backend tests in `api.test.js` and 2 frontend unit tests in `app-helpers.test.mjs`. | `bizflow-server/tests/api.test.js`, `bizflow-client/tests/app-helpers.test.mjs` | **Fixed and verified** |

---

## 4. Complete Updated Audit Status Table

### Code, Security, UI & Workflow Findings (`F-01` – `F-38`)
- **F-01** (Duplicate compliance creation on second New approval): **Requires manual decision** — Existing suite explicitly enforces idempotency *per application* while permitting distinct obligations (`api.test.js:4515`). Blocking repeated first-time approvals or adding a unique `{ business, approval }` index must await the F-02 / D-13 business decision.
- **F-02** (Existing A/B duplicate compliance pair): **Requires manual decision** (see §10).
- **F-03** (Sensitive backups in workspace): **Fixed and verified** (`.gitignore` rules); **Requires manual decision** to relocate existing `bizflow-server/backups/`.
- **F-04** (Admin peer credentials): **Fixed and verified**.
- **F-05** (Active officer department invariant): **Fixed and verified** (code); legacy record **Requires manual decision**.
- **F-06** (Finalized status casing): **Fixed and verified**.
- **F-07** (Officer dropdown department filter): **Fixed and verified**.
- **F-08** (Repeated assignment idempotency): **Fixed and verified**.
- **F-09** (Deactivated approval renewal): **Fixed and verified** (API + backend tests); UI flow **Fixed but not fully tested** (needs browser E2E run).
- **F-10** (Approval form category selection + field filter): **Fixed and verified** (including fixing test #28 regression).
- **F-11** (Submit validation + category compatibility): **Fixed and verified** (including post-draft category change guard).
- **F-12** (Documents Replace/Delete gating): **Fixed and verified**.
- **F-13** (Non-renewal compliance link guard): **Fixed and verified**.
- **F-14** (Workflow auto-routing engine): **Requires manual decision** (clearly labelled config-only templates in UI/README).
- **F-15** (Reports/Audit date filters + pagination): **Fixed and verified**.
- **F-16** (500-item client caps & client-side dependency counts): **Still unresolved** (low-to-medium scale item; backend supports pagination/search, full client-side server-pagination migration and dedicated dependency-counts endpoint remain future work for datasets >500 applications).
- **F-17** (Header search dead pages): **Fixed and verified**.
- **F-18** (Admin document preview/download): **Fixed and verified**.
- **F-19** (Modal focus trap/restore): **Fixed and verified** (manual screen-reader/keyboard audit still recommended).
- **F-20** (Business server validation): **Fixed and verified**.
- **F-21** (Notification unread count truncation / avatar list projection): **Fixed and verified** (unbounded admin user/department/approval list queries remain a scale consideration).
- **F-22** (Automated test coverage gaps): **Fixed and verified** for targeted regressions; rate-limit 429 test and Playwright console-warning assertions remain optional future hardening.
- **F-23** (Inactive officer without department): **Requires manual decision** (code blocks reactivation without active department; DB record untouched).
- **F-24** (Legacy compliance history entry missing structured refs): **Requires manual decision** (see §10).
- **F-25** (AdminHeader titles): **Fixed and verified**.
- **F-26** (Post-login deep-link redirect): **Fixed and verified**.
- **F-27** (Terms link dead anchor): **Fixed and verified**.
- **F-28** (Forgot-password placeholder): **Fixed and verified** (honest messaging; real email reset requires an external mail provider if desired).
- **F-29** (Admin email/summary settings preference-only): **Not applicable / Requires manual decision** (honestly labelled in UI; external mailer not configured).
- **F-30** (Admin reset user password UI): **Fixed and verified**.
- **F-31** (Approval fields + category rename): **Fixed and verified** for approval fields; category rename remains optional/unimplemented.
- **F-32** (Unused API endpoints): **Not applicable** (API contracts preserved; `/api/officer/dashboard` is now tested; `approvalService.getApproval` is now used by F-09).
- **F-33** (Business user department invariant): **Fixed and verified**.
- **F-34** (Officer legacy draft filter): **Fixed and verified** (both `/api/applications` and `/api/officer/applications`).
- **F-35** (Concurrency guards): **Fixed and verified** (atomic guarded transitions for submit, review status update, and assignment).
- **F-36** (`useId` modal IDs / console warning assertions): **Fixed and verified** (`useId`); E2E console assertions **Still unresolved**.
- **F-37** (Dead placeholders / demo arrays): **Fixed and verified**.
- **F-38** (Workflow officer–dept compatibility & inactive dept): **Fixed and verified**.

### Deployment Findings (`D-01` – `D-05`)
- **D-01** (`TRUST_PROXY` default `0` in production): **Fixed and verified**.
- **D-02** (Durable upload storage safeguard): **Fixed and verified** (startup warning + `.env.example` documentation); actual persistent volume mount **Requires manual decision**.
- **D-03** (Database-aware `/api/health` returning `503` when disconnected): **Fixed and verified**.
- **D-04** (Route-level frontend lazy loading): **Fixed and verified**.
- **D-05** (GitHub Actions CI workflow): **Fixed but not fully tested** (created `.github/workflows/ci.yml`; runs on push/PR once repository is hosted on GitHub).

### Read-Only Original Database Findings (`D-11` – `D-15`)
All **Requires manual decision** — strictly untouched in this pass. See §10.

---

## 5. Exact Files Modified / Created

### Backend
- `bizflow-server/controllers/officerController.js` — F-34 draft filter guard; F-35 atomic status-guarded transition.
- `bizflow-server/controllers/applicationController.js` — F-10 cross-approval filter fix preserving custom/legacy keys + prototype-key guard; F-11 post-draft category compatibility check; F-35 atomic status-guarded submit; partial upload rollback cleanup.
- `bizflow-server/controllers/approvalController.js` — F-09 scoped `?complianceRecordId=` authorization for deactivated approvals.
- `bizflow-server/controllers/adminController.js` — Replaced `{ new: true }` with `{ returnDocument: 'after' }` in `assignApplication`.
- `bizflow-server/server.js` — D-02 production startup warning for non-absolute/unset `UPLOAD_DIR`.
- `bizflow-server/tests/api.test.js` — Added 7 regression tests (F-09, F-11, F-34, F-35 ×2, `/api/officer/dashboard`, D-03).

### Frontend
- `bizflow-client/src/services/approvalService.js` — Added query `params` + `encodeURIComponent` to `getApproval`.
- `bizflow-client/src/pages/business/Compliance.jsx` — Allowed initiating renewal for deactivated approvals (while still blocking expired or pending renewals).
- `bizflow-client/src/pages/business/NewApplication.jsx` — Loaded deactivated approval via scoped `complianceRecordId` for renewal prefill with clear banner.
- `bizflow-client/src/components/layout/DashboardLayout.jsx` — Removed redundant 300-row audit-log fetch on `/admin/audit-logs`.
- `bizflow-client/src/routes/AppRoutes.jsx` — Added `React.lazy` + `Suspense` route-level code splitting (D-04).
- **New:** `bizflow-client/tests/app-helpers.test.mjs` — Added unit tests for F-10 and F-12.

### CI & Documentation
- **New:** `.github/workflows/ci.yml` — Automated backend tests (isolated `bizflow_ci_test` MongoDB), frontend unit tests, and production build.
- **New:** `BIZFLOW_REMAINING_WORK_REPORT.md` — This report.

---

## 6. Tests Executed & Results

| Suite | Command | Target / DB | Result |
|---|---|---|---|
| Backend full suite (initial run) | `npm test` in `bizflow-server` | Isolated `bizflow_test` | 100 passed / 1 failed (pre-existing test #28: `customPreserved`) |
| Backend full suite (final run after fix) | `npm test` in `bizflow-server` | Isolated `bizflow_test` | **101 passed / 0 failed / 0 skipped** (192.5s) |
| Frontend unit tests | `npm run test:unit` in `bizflow-client` | Node test runner | **10 passed / 0 failed / 0 skipped** |
| Frontend production build | `npm run build` in `bizflow-client` | Vite 6 production build | **PASS** — 2342 modules, **0 chunk-size warnings** (`index`: 307.73 kB / 97.92 kB gzip; `CategoricalChart`: 371.46 kB; `BarChart`: 67.01 kB) |
| Original DB read-only count check | Read-only Mongo count script | `bizflow` | **PASS** — counts identical to baseline (`users: 27`, `businesses: 6`, `departments: 9`, `approvalcatalogues: 13`, `applications: 17`, `documents: 55`, `compliancerecords: 7`, `notifications: 165`, `auditlogs: 289`, `settings: 3`) |
| Browser E2E (`tests/*.e2e.mjs`) | Not executed in this pass | Requires isolated `bizflow_e2e` backend + Vite proxy | **Not run** |
| ESLint / lint scripts | Not configured in `package.json` | — | **N/A** |

---

## 7. Security Improvements

1. **Closed officer draft-leakage path (F-34):** `GET /api/officer/applications?status=draft` now returns an empty list regardless of query filter, matching `GET /api/applications`.
2. **Closed concurrent transition races (F-35):** Atomic status-guarded `findOneAndUpdate` on both `submitApplication` and `updateApplicationStatus` prevents duplicate state transitions, notifications, and audit events.
3. **Scoped deactivated-approval access (F-09):** `GET /api/approvals/:id?complianceRecordId=<id>` grants read access to an inactive approval *solely* to the authenticated business owner of a matching `ComplianceRecord` (other owners receive `404`).
4. **Prototype-pollution guard in form-value filtering:** `filterFormValuesForApproval` explicitly skips `__proto__`, `constructor`, and `prototype`.
5. **Post-draft category enforcement (F-11):** `submitApplication` re-validates business-category compatibility before submission.
6. **Upload rollback hygiene:** Partial failures during multi-file application uploads now roll back already-persisted documents and remove files instead of leaving orphans.

---

## 8. Database Issues Requiring Manual Decisions (Original `bizflow` DB — Untouched)

No migrations, seeds, merges, or deletes were executed on `bizflow`. Each item requires explicit approval and a fresh external backup before action:

1. **D-11 / F-05 — Active officer without department:** User `6b2ac2dac83fd07f8ed7bf73` (`role: officer`, `accountStatus: active`, `department: null`). Assign an explicit active department via Admin → Manage Users or deactivate.
2. **D-12 / F-23 — Inactive officer without department:** User `6b2a387049ff8177e0c7cc06` (`role: officer`, `accountStatus: inactive`, `department: null`). Leave as-is unless reactivating (reactivation now requires an active department).
3. **D-13 / F-02 — Duplicate compliance pair:** Gupta Tech Solutions (`6b2ba1b2137180688dbe38ef`) + MSME Support & Registration Discovery (Demo) (`6b2a0f6d6aa8dfd2a6b1dbb3`): Record A (`6b2c091438c7d9ec2bfc40d9`, expiry `2028-12-23`) and Record B (`6b2cb425a33fe2c01b0b9f92`, expiry `2029-12-24`). See `BIZFLOW_COMPLIANCE_DUPLICATE_INVESTIGATION.md` for full evidence. **Migration proposal only:** confirm intent → take external backup → rehearse canonical merge/archive and re-pointing on an isolated copy → apply only after written approval → optionally decide on F-01 (unique `{ business, approval }` index).
4. **D-14 / F-24 — Legacy compliance history entry:** Record A `history[0]` lacks structured `applicationId`/`applicationNumber` fields (referenced in `note` only). Backfill during the approved D-13 migration while keeping `note` intact.
5. **F-03 — Existing backup files on disk:** `bizflow-server/backups/compliance-renewal-2026-12-24T08-23-53-362Z/` contains PII/internal notes. Although gitignored, relocate it outside the project directory into encrypted backup storage (not deleted automatically per task rules).

---

## 9. Deployment Readiness Assessment & Remaining Blockers

**Codebase readiness:** **Ready for staging / pre-production verification.** All critical/high code issues, concurrency guards, route lazy loading, database-aware health checks, safe `TRUST_PROXY` default, and automated test coverage for the remediated defects are complete and passing.

**Operational items required before production go-live (cannot be performed inside source code):**
1. **Production secrets & env vars:** `NODE_ENV=production`, strong unique `JWT_SECRET` (≥32 chars, no placeholder), MongoDB Atlas/TLS `MONGO_URI`, HTTPS-only `CLIENT_URL` origins, `COOKIE_SAMESITE=none` if frontend and API are cross-site, and explicit `TRUST_PROXY=true` (or exact hop count) **only** behind a trusted reverse proxy.
2. **Durable private upload storage (D-02):** Configure an absolute `UPLOAD_DIR` pointing to persistent, backed-up, non-public storage (object storage or mounted persistent volume).
3. **Database backups & recovery:** Schedule automated MongoDB backups and rehearse restoration on an isolated cluster.
4. **Manual DB decisions:** Resolve D-11 and D-13 (§8) and relocate `bizflow-server/backups/`.
5. **Final pre-release E2E smoke test:** Run all 5 Playwright suites (`test:e2e`, `test:e2e:roles`, `test:e2e:workflows`, `test:e2e:approvals`, `test:e2e:responsive`) against an isolated `bizflow_e2e` backend — including verifying the F-09 deactivated-approval renewal flow in a real browser — plus manual keyboard/screen-reader and cross-browser/mobile checks.
6. **Scalability roadmap (non-blocking for initial launch):** Complete server-side pagination/counts on Admin/Officer/Business list pages to eliminate the remaining `limit: 500` client fetches (F-16) before crossing 500+ active applications.
7. **GitHub Actions CI (D-05):** Initialize/push repository to GitHub (when ready) to verify `.github/workflows/ci.yml` executes cleanly on a runner.

*End of BIZFLOW_REMAINING_WORK_REPORT.md*
