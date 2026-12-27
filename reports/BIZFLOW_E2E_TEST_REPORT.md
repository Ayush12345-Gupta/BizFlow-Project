# BizFlow — Browser E2E Test Report

**Date:** 2026-12-27  
**Framework:** Playwright Core (`playwright-core`) driving headless system Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`)  
**Command environment:** Node v22.17.0, Windows PowerShell  
**Final result:** **7 / 7 suites PASSED** on the final source; **0 unexpected browser console errors/warnings**, **0 uncaught page errors**.

---

## 1. Isolated Test Environment

| Component | Configuration |
|---|---|
| Backend | `bizflow-server` started with `PORT=5100`, `NODE_ENV=development`, `MONGO_URI=mongodb://127.0.0.1:27017/bizflow_e2e_verify`, scratch `UPLOAD_DIR`, high test-only rate limits, `CLIENT_URL=http://localhost:5180` |
| Frontend | Vite dev server on port `5180` with `VITE_PROXY_TARGET=http://localhost:5100` |
| Database | Dedicated isolated `bizflow_e2e_verify`, seeded with `npm run seed` using test-only admin credentials; **dropped after verification** |
| Original DB | `bizflow` was never used by E2E; counts verified read-only before and after (unchanged) |
| Browser | Headless Chrome, isolated browser context per suite, viewport 1440×1000 unless testing responsiveness |
| Cleanup | Background backend and Vite processes stopped; ports 5100/5180 confirmed free; failure screenshots removed |

Run pattern used:

```powershell
# In bizflow-client, with isolated backend + Vite running:
$env:NODE_ENV = 'development'
$env:E2E_BASE_URL = 'http://localhost:5180'
$env:E2E_ADMIN_EMAIL = '<test-only admin email>'
$env:E2E_ADMIN_PASSWORD = '<test-only admin password>'
npm run test:e2e:roles
npm run test:e2e:workflows
npm run test:e2e:approvals
npm run test:e2e:renewal
npm run test:e2e:rejection
npm run test:e2e:responsive
npm run test:e2e
```

Each suite registers uniquely named users/businesses/applications per run (timestamp-based `RUN_ID`) and asserts zero `pageerror` events plus zero unexpected console `error`/`warning` messages via `tests/consoleGuard.mjs`. Only expected `4xx` resource-load console entries and the deliberately fetched revoked blob URL are exempted.

---

## 2. Final Suite Results

| Suite | npm script | Steps / Scope | Result |
|---|---|---|---|
| Full workflow (`tests/e2e.mjs`) | `test:e2e` | **24 steps** — favicon, business registration/login/logout/refresh/cross-role blocking, duplicate & invalid login, business profile creation, draft save, document upload + submit, My Applications tracking, admin user/officer creation with request-gating checks, department dependencies/deletion rules, category management without unmount, approval entry creation, assignment, officer review + document preview/verify + private note + correction request, business correction upload + resubmit, officer approval, admin verification/audit logs/internal notes read-only/finalised assignment hidden/document preview, admin table containment at 1024/1280/1440px, notifications/timeline, renewal creation → assignment → approval → expiry extension + history, document blob preview/revoke, logout/protected redirect, other-owner document denial | **PASSED** |
| Role registration (`tests/role-registration.e2e.mjs`) | `test:e2e:roles` | **3 steps** — fixed Business Owner role UI, registration → login → role home + cross-role URL blocking + logout, direct API Officer/Admin registration rejected (403) | **PASSED** |
| Workflow management (`tests/workflow-management.e2e.mjs`) | `test:e2e:workflows` | **4 steps** — create ordered stages + optional officer, reorder/down, edit + add stage, duplicate stage rejection (400) + Escape modal close, delete workflow | **PASSED** |
| Approval catalogue (`tests/approval-catalogue.e2e.mjs`) | `test:e2e:approvals` | **2 steps** — linked approval fixture application, delete linked approval → deactivated (not deleted) + UI inactive badge + status filter + edit modal shows inactive status | **PASSED** |
| Deactivated-approval renewal (`tests/deactivated-renewal.e2e.mjs`) | `test:e2e:renewal` | **2 steps** — approved linked application creates compliance record and approval is deactivated via API; owner starts renewal from Compliance with “Deactivated approval (renewal only)” banner, pre-selected business/approval and renewal purpose | **PASSED** |
| Rejection & access (`tests/rejection-access.e2e.mjs`) | `test:e2e:rejection` | **7 steps** — rejection fixture submitted/assigned; owner views submitted details; officer rejects with reason + private note; owner sees Rejected status, reason, “Application rejected” notification, no private note; other business owner cannot open copied detail URL (Content does not include application/business); Admin Reports date-range filter fires API with `dateFrom` and shows Clear dates; Admin Settings toggles compact tables and saves (200 + success message) | **PASSED** |
| Responsive smoke (`tests/responsive-smoke.e2e.mjs`) | `test:e2e:responsive` | **9 combinations** (Business Owner / Officer / Admin × 390px / 768px / 1440px); **90 route visits** across all role pages with sidebar drawer/scrim checks and document horizontal-overflow checks; console guard on every page | **PASSED** |

---

## 3. Requested Workflow Coverage Map

| Requested area | Covered by |
|---|---|
| Business Owner: registration, login/logout, profile, application creation, uploads, tracking, corrections, resubmission, approval, renewal, notifications | Full workflow E2E + Role registration + Rejection suite |
| Business Owner: rejection | Rejection & access E2E (status, reason, notification, privacy) |
| Officer: login, assigned listing, review, document verification, request corrections, approve, internal notes, department authorization | Full workflow E2E + rejection suite; department compatibility enforced in backend tests (`F-07`/`F-35`) |
| Officer: reject | Rejection & access E2E (with reason + private note) |
| Admin: login, analytics, user management, officer management, department management, approval catalogue, assignment, audit logs, reports, settings | Full workflow E2E + workflow/approval suites + rejection suite (Reports filter + Settings save) + responsive smoke (all admin routes) |
| Security: role escalation, invalid registration roles, cross-business document & application denial, private-note isolation, logout/session redirect, document streaming authorization | E2E suites above + backend 109-test suite (JWT/session/cookie/origin/upload/IDOR negatives) |
| Security: invalid JWT / expired session / CSRF/origin rejection / unassigned officer access / upload spoofing / rate limiting | Backend API/integration suite (109 tests, including real HTTP 429 coverage for general and auth limiters via `rateLimitApi.test.js` / `rateLimitAuth.test.js`) |
| Responsive desktop/mobile | Responsive smoke at 390 / 768 / 1440px across all roles |

---

## 4. Issues Found During E2E Execution and Resolved

1. **Console guard caught React Router v7 future-flag warnings** → enabled future flags; later upgraded to React Router 7.18.8 (flags default) and removed obsolete prop.
2. **Console guard caught genuine React warning** — `declarationAccepted` checkbox became uncontrolled when switching approvals → preserved field in `COMMON_FORM_FIELD_IDS`; warning gone.
3. **Workflow E2E selector ambiguity** (`label:has-text("Department")` also matched Responsible officer helper text) → scoped to label starting with `Department`.
4. **Approval-catalogue fixture rejected with 400** because required approval-specific field `outletType` (F-11 server validation) was missing from fixture → added field.
5. **Main E2E race** reading business dropdown options before async directory loaded → added deterministic option wait.
6. **Expected revoked-blob console error** from the test’s intentional fetch after revoke → precise URL-scoped exemption in console guard (does not hide other errors).
7. **Ambiguous page headings** (`h1` + `h2`) after router timing change → targeted `level: 2`.
8. **Stale logout redirect state** discovered by the new rejection suite: after logout, a `from` URL from the previous session could remain on `/login`, causing the next same-role login to land on the previous user’s application URL (“Application not found”; no data leak). Fixed by `signedOut` tracking in `AuthContext`, omitting `from` in `ProtectedRoute` after explicit logout, and clearing history state in logout handlers.
9. **New rejection/access suite added** to close the browser coverage gap for rejection, cross-business application denial, reports date filtering and admin settings persistence.
10. **Router v7 upgrade** re-verified across all 7 suites.

All fixes were followed by a complete clean re-run of all 7 suites (fresh isolated DB), all passing.

---

## 5. Known E2E Limitations

- Tests run in headless Chrome only; Firefox/Safari and real mobile hardware are manual UAT items.
- Rate-limit 429 behavior is not exercised in E2E (test servers use high limits; backend tests intentionally skip rate limiting).
- Screen-reader/assistive-technology verification remains manual; modal focus trap is implemented and covered by code/unit-level checks.
- PDF preview assertions check authenticated streaming, blob URL lifetime and MIME; visual rendering of arbitrary PDF viewers is browser-dependent.

---

**Conclusion:** All browser E2E suites pass with console and page-error guards active. The application’s Business Owner, Officer and Admin workflows and key security-isolation paths are verified end to end.
