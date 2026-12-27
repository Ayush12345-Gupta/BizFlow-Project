# BizFlow — Business Approval & Compliance Management Platform

BizFlow is a complete MERN full-stack application for managing business approval applications across three roles:

- **Business Owner** — create business profiles, discover approvals, submit applications and documents, respond to correction requests, and track compliance.
- **Officer** — review assigned applications, verify documents, add private internal notes, request corrections, and approve or reject.
- **Admin** — manage users, departments, approval catalogue, workflows, assignments, reports, audit logs, and platform settings.

All three portals use **one shared MongoDB `Application` record**, so status, timeline, notifications, documents, and audit history stay synchronized for every role.

> **Demo data notice:** seeded approval catalogue entries, departments, and compliance-related content are clearly labelled `DEMO DATA`. They are illustrative, unverified sample records and are not official Maharashtra government rules. BizFlow does not integrate with any government API.

---

## Architecture

```
React + Vite SPA (bizflow-client)
        │  axios with credentials: 'include' (/api via Vite proxy in dev)
        ▼
Express REST API (bizflow-server, ES modules)
  ├── Auth (JWT in HttpOnly cookie, bcryptjs password hashing)
  ├── Role + ownership authorization middleware
  ├── Application workflow service (shared record for all roles)
  ├── Document storage (Multer, private uploads directory)
  ├── Notifications + timeline + audit logging
  └── Mongoose models
        │
        ▼
MongoDB (single shared database, e.g. bizflow)
```

### Technologies

| Layer | Stack |
|---|---|
| Frontend | React 18, React Router 7 (react-router-dom 7.18.8), Vite 6, Axios, Recharts, Lucide React |
| Backend | Node.js, Express 4, Mongoose 9, JWT, bcryptjs, Multer 2 |
| Security | Helmet, CORS with credentials, cookie-parser, express-rate-limit, origin checks, startup environment validation, input validation, token-version session invalidation, upload signature checks |
| Testing | Node test runner + Supertest (API), Playwright Core with system Chrome (browser E2E) |
| Database | MongoDB |

---

## Folder Structure

```
bizflow/
├── .gitignore
├── README.md
├── bizflow-server/
│   ├── .env.example
│   ├── .gitignore
│   ├── server.js                 # Express app, middleware, health endpoint, route mounting
│   ├── config/db.js              # MongoDB connection (awaits index initialization)
│   ├── config/env.js             # Startup environment validation + cookie/origin helpers
│   ├── models/                   # User, Business, Department, Application, Document,
│   │                             # Notification, ApprovalCatalogue, AuditLog, ComplianceRecord, Setting
│   ├── controllers/              # Auth, business, application, document, officer, admin,
│   │                             # approval, notification, compliance
│   ├── routes/                   # /api/auth, /businesses, /applications, /documents, /officer, /admin, ...
│   ├── middleware/               # protect, authorize, upload, centralized error handler
│   ├── services/                 # application workflow, document storage, notifications, audit, retention
│   ├── utils/                    # serializers, validators, status maps, asyncHandler
│   ├── scripts/seed.js           # secure idempotent seed script
│   ├── scripts/cleanup.js        # manual retention cleanup (notifications + audit logs)
│   ├── tests/api.test.js         # full API integration / workflow / security regression tests
│   └── uploads/                  # private document storage (never served publicly)
└── bizflow-client/
    ├── .env.example
    ├── .gitignore
    ├── package.json
    ├── vite.config.js            # dev proxy /api → http://localhost:5000
    ├── src/
    │   ├── services/             # centralized Axios API client + domain services
    │   ├── context/AuthContext.jsx
    │   ├── routes/               # ProtectedRoute, RoleBasedRoute, AppRoutes
    │   ├── layouts/              # Business, Officer, Admin, Auth layouts
    │   ├── components/           # dashboards, forms, layout, common UI
    │   └── pages/                # auth, business, officer, admin pages
    └── tests/*.e2e.mjs           # browser E2E suites (7) using Playwright Core + system Chrome
```

---

## MongoDB Setup

1. Install MongoDB locally (or use MongoDB Atlas).
2. Ensure the MongoDB service is running, for example:
   ```powershell
   Get-Service MongoDB
   ```
3. Default local connection strings:
   - Development: `mongodb://127.0.0.1:27017/bizflow`
   - API tests: `mongodb://127.0.0.1:27017/bizflow_test`
   - Optional browser E2E database: `mongodb://127.0.0.1:27017/bizflow_e2e`

The test suite drops `bizflow_test` during cleanup. The seed script creates collections, indexes, demo departments, demo approval catalogue entries, and default settings.

---

## Environment Variables

### `bizflow-server/.env`

Copy `bizflow-server/.env.example` to `bizflow-server/.env` and adjust values:

```ini
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/bizflow
TEST_MONGO_URI=mongodb://127.0.0.1:27017/bizflow_test
MONGO_SERVER_SELECTION_TIMEOUT_MS=10000
JWT_SECRET=replace_with_a_long_random_secret_at_least_32_chars
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173
UPLOAD_DIR=uploads
COOKIE_SAMESITE=lax
TRUST_PROXY=false
API_RATE_LIMIT_MAX=1000
AUTH_RATE_LIMIT_MAX=30
NOTIFICATION_RETENTION_DAYS=90
AUDIT_LOG_RETENTION_DAYS=365

# Initial admin account used only by scripts/seed.js
ADMIN_NAME=BizFlow Administrator
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change_this_password
```

- Environment variables are validated at startup by `config/env.js` before the server, seed, or cleanup script connects to MongoDB. Missing `MONGO_URI`, a `JWT_SECRET` shorter than 32 characters, invalid `JWT_EXPIRES_IN`/`COOKIE_SAMESITE` values, malformed origins, or non-HTTPS `CLIENT_URL` origins in production fail fast with a clear error.
- `JWT_SECRET` must be a long random secret in real deployments; placeholder values are rejected when `NODE_ENV=production`.
- `CLIENT_URL` accepts a comma-separated list of allowed frontend origins (no paths). Production origins must use `https://`.
- `COOKIE_SAMESITE` accepts `strict`, `lax`, or `none`. Production cookies are always `HttpOnly` and `Secure`; `none` also forces `Secure` (use it only when the HTTPS frontend and API are on different sites).
- `TRUST_PROXY` should be `true` (or a hop count) only when the API runs behind a trusted HTTPS reverse proxy; leave `false` for direct connections. Default is `false`.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` are read from the environment by the seed script; never commit real credentials.
- `.env` files are excluded from Git by the root, server, and client `.gitignore` rules; only `.env.example` placeholders are tracked. Never put secrets in `VITE_*` variables — Vite bundles them into the browser.

### `bizflow-client/.env`

Copy `bizflow-client/.env.example` to `bizflow-client/.env`:

```ini
# Leave as /api to use the Vite dev proxy.
# Production: set to your deployed API URL, e.g. https://api.example.com/api
VITE_API_URL=/api
```

`.env`, uploaded files, `node_modules`, and build output are excluded from Git by the provided `.gitignore` files.

---

## Installation and Startup (Windows PowerShell)

### 1. Install backend dependencies

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server
npm install
```

### 2. Seed initial admin and demo data

Set the initial administrator credentials as environment variables, then run the idempotent seed script:

```powershell
$env:ADMIN_NAME = "BizFlow Administrator"
$env:ADMIN_EMAIL = "admin@bizflow.local"
$env:ADMIN_PASSWORD = "Admin@12345"
npm run seed
```

The seed is safe to run repeatedly: existing users, departments, and approvals are not duplicated, and an existing admin account is left unchanged.

### 3. Start the backend

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server
npm run dev
```

Backend: `http://localhost:5000`  
Health check: `http://localhost:5000/api/health`

### 4. Install and start the frontend

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
npm install
npm run dev
```

If your PowerShell session has `NODE_ENV=production`, npm skips devDependencies. Run `$env:NODE_ENV = "development"; npm install --include=dev` before starting Vite or the E2E test.

Frontend: `http://localhost:5173` (Vite proxies `/api` to `http://localhost:5000`).

### Role Registration

Public registration on `/register` always creates **Business Owner** accounts. The Account Role field is fixed to Business Owner, and the backend rejects any attempt to self-register as an Officer or Administrator. Officer and Administrator accounts must be created by an authenticated administrator in **Admin → Manage Users**. Successful registration redirects to `/login` for a manual sign-in. Administrator accounts for initial setup can also be provisioned through `scripts/seed.js` using `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

After login, the role returned from MongoDB determines the dashboard redirect:

- business → `/business`
- officer → `/officer`
- admin → `/admin`

Role guards prevent any role from opening another role's dashboard or protected APIs by URL.

---

## Authentication Details

- **JWT** signed with `JWT_SECRET` (HS256), expiry from `JWT_EXPIRES_IN` (default `7d`), stored in an **HttpOnly cookie** named `bizflow_token`. Each token carries a `tokenVersion` that is checked against the user record on every protected request.
- Cookie flags: `HttpOnly`, `Path=/`, `SameSite` from `COOKIE_SAMESITE` (default `Lax`), `Secure` in production. `maxAge` is derived from `JWT_EXPIRES_IN` for persistent logins (`remember` omitted or `true`); `remember: false` (the UI's unchecked Remember me option) issues a session cookie without `Max-Age`/`Expires`.
- **Session invalidation:** changing a password increments `tokenVersion` and reissues a fresh cookie for the current user, so previously issued tokens stop working immediately. Admin password resets also increment it. Logout increments `tokenVersion` before clearing the cookie, revoking any copied tokens. Account deactivation blocks all requests until reactivated.
- The Axios client uses `withCredentials: true`; no tokens are stored in `localStorage`.
- Backend also accepts `Authorization: Bearer <token>` if an API client supplies one, but the React frontend uses the HttpOnly cookie.
- **Trade-offs:** HttpOnly cookies reduce token exposure to XSS compared with localStorage. State-changing requests additionally verify the request `Origin` against allowed `CLIENT_URL` origins, and CORS is restricted with credentials enabled. In production, serve both frontend and API over HTTPS so the `Secure` cookie is transmitted.
- Passwords are hashed with **bcryptjs** (cost 12) and never serialized in responses. Any non-empty password is accepted during registration and login; no uppercase/special-character/maximum-pattern rules are enforced.
- Email validation accepts valid Gmail addresses (e.g. `name@gmail.com`) and other valid email formats; empty or malformed emails are rejected on registration and login.
- Role checks are enforced server-side (`protect` + `authorize(...)`); frontend role values are never trusted. Login reads the user's stored role from MongoDB, ignoring any role supplied by the client.
- `POST /api/auth/register` creates Business Owner accounts only. Requests for `officer` or `admin` roles are rejected with 403, invalid roles and duplicate emails with 400, and the stored role is always `business`.
- Admin can create `officer` (and `business`) accounts; the admin endpoint refuses `admin`.
- Account deactivation is checked on every protected request; deactivated users are blocked.
- Session restoration after refresh uses `GET /api/auth/me`, which returns the database role and keeps the user on the correct dashboard.
- Logout clears the HttpOnly cookie and resets AuthContext.

---

## API Endpoints

Base path: `/api`. Unless noted, routes require authentication.

### Health

| Method | Endpoint | Access |
|---|---|---|
| GET | `/health` | Public |

### Authentication

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/auth/register` | Public | Register a Business Owner account (Officer/Admin roles rejected) |
| POST | `/auth/login` | Public | Login and issue HttpOnly cookie |
| POST | `/auth/logout` | Public | Clear auth cookie |
| GET | `/auth/me` | Authenticated | Current session user |
| PUT | `/auth/profile` | Authenticated | Update profile / department / avatar |
| PUT | `/auth/password` | Authenticated | Change password with current password verification |

### Businesses

| Method | Endpoint | Access |
|---|---|---|
| GET | `/businesses` | business (own), officer (assigned), admin (all) |
| POST | `/businesses` | business |
| GET | `/businesses/:id` | owner, assigned officer, admin |
| PUT | `/businesses/:id` | owner, admin |
| DELETE | `/businesses/:id` | owner, admin (blocked if linked records exist) |

### Approvals and Categories

| Method | Endpoint | Access |
|---|---|---|
| GET | `/approvals` | Authenticated (active catalogue, filters/search supported) |
| GET | `/approvals/:id` | Authenticated |
| GET | `/categories` | Authenticated |

### Applications

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/applications` | business (own), officer (assigned, non-draft), admin (non-draft) | Search/filter/paginate shared records |
| POST | `/applications` | business | Create draft |
| GET | `/applications/:id` | owner, assigned officer, admin | Details (private notes hidden from business) |
| PUT | `/applications/:id` | business owner | Update draft / correction-required application |
| DELETE | `/applications/:id` | business owner | Delete draft only |
| POST | `/applications/:id/documents` | business owner | Upload application documents (Multer, up to 10 files, 5 MB each) |
| POST | `/applications/:id/submit` | business owner | Submit or resubmit after corrections |

Workflow statuses: `Draft` → `Submitted` → `Under Review` → `Correction Required` → `Approved` / `Rejected`. Invalid transitions are rejected.

### Documents

| Method | Endpoint | Access |
|---|---|---|
| GET | `/documents` | Role-scoped list |
| POST | `/documents` | business (own business), admin |
| GET | `/documents/:id` | Authorized users only |
| GET | `/documents/:id/download` | Authorized users only (inline or `?download=1`; version via `?versionId=`) |
| PUT | `/documents/:id/replace` | business (draft/correction only) or admin |
| PATCH | `/documents/:id/verify` | assigned officer or admin |
| DELETE | `/documents/:id` | owner/admin with status rules |

Accepted types: PDF, JPG, JPEG, PNG. Uploads are stored privately in `UPLOAD_DIR` and are not served by any static route.
- Uploads are limited to 10 files at a time, 5 MB each. The declared MIME type, extension, and the file's leading magic bytes must all match (PDF `%PDF-`, JPEG, PNG signatures); spoofed files are rejected and deleted.
- Stored paths are resolved with a contained single-filename check; traversal and directory components are rejected. Files are written with random names, and files from failed/uncommitted uploads are cleaned up.
- Downloads are authorized per role/ownership, stream from private storage only, use `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`, and force attachment for unknown MIME types. `Cache-Control` is `private, no-store`.
- Database indexes support the role-scoped document/application/notification queries; application numbers are retried on collision (unique index) before failing.

### Officer Portal

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/officer/dashboard` | officer | Assigned workload statistics |
| GET | `/officer/applications` | officer | Assigned applications |
| GET | `/officer/applications/:id` | officer (assigned only) | Application details |
| PATCH | `/officer/applications/:id/status` | officer (assigned only) | Under Review / Correction Required / Approved / Rejected |
| POST | `/officer/applications/:id/notes` | officer | Private internal note |
| PATCH | `/officer/applications/:id/documents/:documentId` | officer | Document verification |
| GET | `/officer/documents` | officer | Documents for assigned applications |

Correction Required and Rejected require a reason. Private `officerNotes` and `officerActivity` are never serialized to business owners.

### Admin Portal (all routes require `admin`)

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/admin/dashboard` | Live MongoDB statistics + recent audit activity |
| GET | `/admin/reports` | Status counts, department breakdown, 6-month trends |
| GET | `/admin/users` | List/search/filter users |
| POST | `/admin/users` | Create officer/business account |
| PATCH | `/admin/users/:id` | Update user details/role/status/department |
| PATCH | `/admin/users/:id/status` | Activate/deactivate account |
| GET/POST | `/admin/departments` | List/create departments |
| PUT/DELETE | `/admin/departments/:id` | Update/delete department |
| GET/POST | `/admin/approvals` | List/create approval catalogue entries |
| PUT/DELETE | `/admin/approvals/:id` | Update/delete/deactivate approval |
| GET/POST | `/admin/categories` | List/add categories |
| DELETE | `/admin/categories/:category` | Remove unused category |
| GET/POST | `/admin/workflows` | List/create workflows |
| PUT/DELETE | `/admin/workflows/:id` | Update/delete workflows |
| GET/PUT | `/admin/settings` | Admin preferences |
| GET/POST | `/admin/notifications` | List/create announcements |
| PATCH/DELETE | `/admin/notifications/:id` | Update/delete announcement |
| GET | `/admin/applications` | All submitted applications |
| GET | `/admin/applications/:id` | Application details/history |
| PATCH | `/admin/applications/:id/assign` | Assign application to officer |
| GET | `/admin/audit-logs` | Private audit log history |

Workflow definitions are validated against existing departments, configured categories, active officers, and unique stage names/ids. They are stored as admin configuration in Settings; application department routing currently follows the approval catalogue entry and explicit admin officer assignment (workflows are not an automatic routing engine yet).

Application assignment requires an active officer whose department matches the application's department (an admin can move an application to another department by supplying a valid `departmentId` together with a compatible officer).

### Notifications and Compliance

| Method | Endpoint | Access |
|---|---|---|
| GET | `/notifications` | Authenticated (personal + role broadcasts + unread count) |
| PATCH | `/notifications/:id/read` | Owner/visible recipient |
| PATCH | `/notifications/:id/unread` | Owner/visible recipient |
| PATCH | `/notifications/read-all` | Authenticated |
| GET | `/compliance` | business (own), officer (assigned businesses), admin (all) |
| GET | `/compliance/:id` | Authorized owner/officer/admin |

Notifications are generated for submission, assignment, review start, document verification, correction request, approval, and rejection. Timeline entries and audit logs are written on important actions.

---

## Testing

### Latest verified results (2026-12-27)

- **Backend API/integration/security suite:** 110 passed / 0 failed (`bizflow_test`, isolated; includes HTTP 429 rate-limit, internal-note department snapshot, upload rollback, and >500-application pagination/summary/priority regressions).
- **Frontend unit tests:** 11 passed / 0 failed.
- **Browser E2E:** 7 / 7 suites passed against isolated `bizflow_e2e_verify` (backend port 5100, Vite port 5180): role registration, workflow management, approval catalogue, deactivated-approval renewal, rejection & access, responsive smoke, and full workflow. All suites enforce zero unexpected console errors/warnings and zero uncaught page errors.
- **Production build:** PASS — route-level lazy chunks; main `index` 319.40 kB (102.68 kB gzip); no chunk-size warning.
- **Dependency audit (`npm audit --omit=dev`):** 0 vulnerabilities on backend and frontend (React Router upgraded to 7.18.8 to clear the open-redirect advisory).
- **Original `bizflow` database:** no writes from automated tests (isolated DBs only). See `BIZFLOW_PRODUCTION_READINESS_REPORT.md` §6 for a read-only note on external manual activity observed during the session.

See `BIZFLOW_PRODUCTION_READINESS_REPORT.md`, `BIZFLOW_FINAL_TEST_REPORT.md`, `BIZFLOW_FINAL_PENDING_WORK_REPORT.md`, `BIZFLOW_FINAL_DEPLOYMENT_GUIDE.md`, `BIZFLOW_FINAL_COMPLETION_REPORT.md`, `BIZFLOW_FINAL_SECURITY_AUDIT.md`, `BIZFLOW_E2E_TEST_REPORT.md`, `BIZFLOW_DATABASE_AUDIT_REPORT.md`, `BIZFLOW_HISTORICAL_AUDIT_RECONCILIATION.md`, and `BIZFLOW_DEPLOYMENT_GUIDE.md` for full evidence and remaining manual decisions.

### Backend API integration tests

Prerequisite: MongoDB running locally. Tests use `TEST_MONGO_URI` (`bizflow_test`) and drop it afterwards. Before any destructive cleanup, the suite refuses to run unless the connected database name matches an isolated `*_test` pattern and is not `bizflow`.

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-server
npm test
```

Coverage includes health, unauthenticated blocking, public/Business Owner registration, Gmail + short-password registration, duplicate and invalid-email rejection, rejection of privileged public registration roles, duplicate registration, admin setup, all roles' login and role checks, business creation, draft editing, uploads, validation, secure downloads, assignment, officer review, corrections, document verification, approvals, rejections, notifications, compliance, audit logs, dashboards/reports, account deactivation, profile/password changes, and cross-officer access isolation. Security regression tests additionally cover token invalidation after password change/logout, spoofed file signatures, file path traversal rejection, application-number collision retries, inactive-approval visibility/query injection handling, safe error responses, startup environment validation, and retention cleanup behavior.

### Frontend unit tests

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
npm run test:unit
```

Runs the Node test runner over `tests/*.test.mjs` (approval field category selection, document action permissions, assignment helpers, department dependencies, officer review actions).

### Frontend production build

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
$env:NODE_ENV = "production"
npm run build
```

### Browser E2E test

`tests/e2e.mjs` drives Chrome/Edge through the complete Business Owner → Admin → Officer → corrections → approval → renewal → Admin verification scenario, including login/logout, refresh persistence, private-note isolation, notifications, timelines, compliance expiry extension/history, document security, and audit logs.

Prerequisites:

1. MongoDB running.
2. A seeded database reachable by the backend. The scripts read `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `bizflow-server/.env` (override with `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` if different).
3. Backend running on `http://localhost:5000` and frontend on `http://localhost:5173`.
4. System Chrome or Edge installed (override with `CHROME_PATH` if needed).

Run:

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
$env:NODE_ENV = "development"   # ensures Playwright/Vite dev dependencies are installed
npm run test:e2e
```

`tests/e2e.mjs` verifies registration with a Gmail address and short password, duplicate registration and invalid password errors, login/logout, refresh persistence, cross-role URL blocking, and the full application workflow.

### Role-registration browser E2E

`tests/role-registration.e2e.mjs` verifies the public registration page shows a fixed Business Owner role with no role dropdown, business-owner registration redirects to `/login`, manual login reaches `/business`, cross-role URL blocking works, and direct API attempts to register Officer or Administrator accounts are rejected.

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
$env:NODE_ENV = "development"
npm run test:e2e:roles
```

If required, set `E2E_BASE_URL` (default `http://localhost:5173`). For a clean run, point the backend at a separate database such as `mongodb://127.0.0.1:27017/bizflow_e2e`, seed it, and start both servers against it. The E2E tests create uniquely named records each run and leave them in that database. The Vite dev proxy target can be overridden with `VITE_PROXY_TARGET` (default `http://localhost:5000`) to point the browser at an isolated backend without stopping the main dev servers.

### Additional browser E2E suites

All browser suites should be run against an isolated database and isolated servers (as verified on 2026-12-27):

```powershell
# Backend (isolated DB + scratch uploads):
cd bizflow-server
$env:NODE_ENV = "development"
$env:PORT = "5100"
$env:MONGO_URI = "mongodb://127.0.0.1:27017/bizflow_e2e_verify"
$env:JWT_SECRET = "<test-only 32+ char secret>"
$env:CLIENT_URL = "http://localhost:5180"
$env:UPLOAD_DIR = "<absolute scratch upload directory>"
npm run seed   # with test-only ADMIN_EMAIL / ADMIN_PASSWORD env vars
node server.js

# Frontend (separate terminal):
cd bizflow-client
$env:NODE_ENV = "development"
$env:VITE_PROXY_TARGET = "http://localhost:5100"
npx vite --port 5180 --strictPort
```

Then in a third terminal:

```powershell
cd C:\Users\ayush\OneDrive\Desktop\bizflow\bizflow-client
$env:E2E_BASE_URL = "http://localhost:5180"
$env:E2E_ADMIN_EMAIL = "<test-only admin email used for seed>"
$env:E2E_ADMIN_PASSWORD = "<test-only admin password used for seed>"

npm run test:e2e          # full Business Owner → Admin → Officer → corrections → approval → renewal lifecycle
npm run test:e2e:roles    # public Business Owner registration and blocked privileged signup
npm run test:e2e:workflows # workflow create/edit/stage ordering/validation/delete and modal Escape
npm run test:e2e:approvals # linked approval deletion deactivates instead of deleting; inactive status UI
npm run test:e2e:renewal   # deactivated-approval renewal with "renewal only" banner
npm run test:e2e:rejection # rejection flow, notification/privacy, cross-business denial, reports filter, settings save
npm run test:e2e:responsive # 390px / 768px / 1440px overflow and sidebar navigation smoke across all roles
```

Use a dedicated isolated database for these suites and drop it afterward; never point them at the original `bizflow` database. The E2E database should be seeded with an admin account via `ADMIN_EMAIL`/`ADMIN_PASSWORD` (or `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` overrides).

---

## Development vs Production Notes

- **Dev:** `npm run dev` in both folders; Vite proxies `/api` to `http://localhost:5000`.
- **Production build:** run `npm run build` in `bizflow-client`; deploy `dist/` to your static host/reverse proxy and configure `VITE_API_URL` at build time if the API is on another origin. Configure the proxy/host to forward `/api` if using same-origin.
- **Backend environment:** set `NODE_ENV=production`, a unique random `JWT_SECRET` (32+ chars, not a placeholder), production `MONGO_URI` (with authentication/TLS for Atlas), `UPLOAD_DIR` on durable storage, and one or more HTTPS `CLIENT_URL` origins. Invalid configuration fails at startup.
- **HTTPS requirement:** production cookies are `Secure`, so terminate TLS at a reverse proxy and serve both the frontend and API over HTTPS. Never serve the API over plain HTTP in production. Set `TRUST_PROXY=true` (or the correct hop count) only behind that trusted proxy so client IPs rate limiting works correctly.
- **SPA routing:** `bizflow-client/vercel.json` rewrites non-file routes to `/index.html` so React Router pages load correctly on direct refresh. Set `VITE_API_URL` to the deployed HTTPS API URL (including `/api`) at build time.
- **Graceful shutdown:** the server handles `SIGINT`/`SIGTERM`, stops accepting new connections, closes MongoDB cleanly, and exits. Set `MONGO_SERVER_SELECTION_TIMEOUT_MS` to control initial MongoDB connection timeout.
- **Cookies/CORS:** `COOKIE_SAMESITE=lax` works when frontend and API are same-site; use `none` only when they are on different sites and both are HTTPS. Include all allowed frontend origins in `CLIENT_URL` (comma-separated).
- **Uploads:** persist `UPLOAD_DIR` on durable storage and back it up; it is intentionally not publicly served. Downloads go through authorized `/api/documents/:id/download`. Ensure the reverse proxy does not expose the uploads directory.
- **MongoDB:** use authentication/TLS for Atlas or production deployments, and back up the database. `connectDB` awaits Mongoose model/index initialization before the server starts.
- **Retention cleanup:** `npm run cleanup` (preview with `npm run cleanup:dry`) removes only read personal notifications older than `NOTIFICATION_RETENTION_DAYS` (default 90) and audit logs older than `AUDIT_LOG_RETENTION_DAYS` (default 365). Broadcast announcements and unread notifications are never deleted. This is intentionally manual; schedule it with your ops tooling only after confirming your audit retention policy.
- **Rate limiting:** general API limit defaults to 1000 requests per 15 minutes and `/api/auth/login`/`register` default to 30 per 15 minutes (configurable via `API_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_MAX`); tests skip rate limiting.
- **Error responses:** production hides internal 500 details; invalid JSON, oversized payloads, and Multer limit errors return safe consistent `{ message }` responses without stack traces or secrets.

---

## Known Demo Content

- Seed departments and approval catalogue entries are marked `isDemoData: true` and carry `(Demo)` labels and `DEMO DATA` descriptions.
- No government submission or official verification happens anywhere in the app.
- Demo-labelled UI copy is retained in a few original dashboard areas while all operational data (businesses, applications, documents, users, notifications, compliance records, audit logs) is stored in and read from MongoDB.

---

## Known Limitations & Remaining Manual Decisions

- **Workflow management is configuration-only:** workflow stages are stored and validated as admin planning templates; they do not automatically route applications (applications follow the approval catalogue department plus explicit admin officer assignment).
- **Large-dataset scaling (F-16):** Admin Applications, My Applications, and Officer Assigned Applications now use server-side pagination/search/filtering (plus server-side officer priority/SLA ordering, global application summary endpoint, and detail/draft fetch-by-ID fallbacks); verified with 520+ records in backend tests. Secondary dashboard/Documents/Compliance widgets still read from the 500-row Business/Officer layout context (`DashboardLayout.jsx`) and should move to server aggregates before very large deployments.
- **Original database decisions pending (read-only, untouched):** duplicate compliance pair for Gupta Tech Solutions + MSME approval, active officer `6b2ac2dac83fd07f8ed7bf73` without department, inactive officer `6b2a387049ff8177e0c7cc06`, and legacy compliance history backfill. See `BIZFLOW_DATABASE_AUDIT_REPORT.md` and `BIZFLOW_FINAL_COMPLETION_REPORT.md` §5.
- **Original DB duplicate-creation prevention (F-01):** add the existing-record guard/unique index after the F-02 product decision.
- **Backup folder relocation:** `bizflow-server/backups/` contains prior PII/internal notes; it is gitignored and must be moved to encrypted storage outside the workspace.
- **Email features:** admin email notification/weekly-summary preferences are stored preferences only (no mailer configured); forgot-password email reset is disabled with on-screen guidance (admin-managed password reset is available).
- **Rate-limit 429 behavior:** HTTP 429 enforcement for both general API and auth limiters is covered by dedicated backend integration tests (`rateLimitApi.test.js`, `rateLimitAuth.test.js`); production reverse-proxy load testing remains an operational task.
- **Manual UAT still recommended:** screen-reader/keyboard, Firefox/Safari and real-device checks.
- **External production services:** MongoDB Atlas/TLS, HTTPS hosting, durable private upload volume, scheduled backups, and CI execution on GitHub (`.github/workflows/ci.yml`) require deployment-side configuration.
