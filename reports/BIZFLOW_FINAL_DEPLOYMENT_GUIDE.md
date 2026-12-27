# BizFlow — Final Deployment Guide

**Date:** 2026-12-27  
**Applies to:** Existing BizFlow project (`bizflow-client` React/Vite, `bizflow-server` Node/Express ES modules, MongoDB).  
**Safety:** Do not commit `.env` files, `uploads/`, `backups/`, or secrets. Do not run seeds/migrations against existing production data without approval and a verified backup.

---

## 1. Architecture & Hosting Requirements

```
Browser (HTTPS)
  → Static frontend: bizflow-client (React 18 + Vite 6, SPA; Vercel or Nginx) with VITE_API_URL=https://<api-host>/api
  → Backend: bizflow-server (Node 20+, Express 4) + persistent private disk for uploads
  → MongoDB Atlas (TLS; automated backups for production) / managed MongoDB
```

- **Frontend host:** Vercel (repo `bizflow-client/vercel.json` already rewrites all non-file routes to `/index.html` for React Router deep links) or Nginx (`try_files $uri /index.html;`).
- **Backend host:** Render/Railway/Fly/DigitalOcean/VPS. Must provide **persistent, private disk** mounted at an absolute path for `UPLOAD_DIR`; uploaded files are streamed only through authenticated `/api/documents/:id/download`.
- **Reverse proxy/TLS:** HTTPS required for frontend and API. Terminate TLS at host/proxy and set `TRUST_PROXY` only when a trusted proxy actually sits in front.
- **Database:** MongoDB Atlas with TLS URI; enable backup/continuous backup.
- **Region/Node:** Node 20+ recommended; `npm ci` for reproducibility.

---

## 2. Environment Variables (never commit real secrets)

### Backend `bizflow-server/.env` (production)
| Variable | Required value / notes |
|---|---|
| `NODE_ENV` | `production` (enables Secure cookies, production error hiding, HTTPS origin & secret checks) |
| `PORT` | Host-provided (Render injects); local default 5000 |
| `MONGO_URI` | `mongodb+srv://<user>:<url-encoded-password>@<cluster>.mongodb.net/bizflow?retryWrites=true&w=majority` (TLS) |
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | e.g. `10000` |
| `JWT_SECRET` | At least 32 chars; unique random secret (48-byte hex recommended). Placeholder values rejected in production. |
| `JWT_EXPIRES_IN` | e.g. `7d` (positive duration) |
| `CLIENT_URL` | Exact HTTPS frontend origin(s), comma-separated, no trailing slash/path |
| `COOKIE_SAMESITE` | `none` when frontend/API are on different sites (both HTTPS); `lax` when same-site |
| `TRUST_PROXY` | `true` (or exact hop count) **only** behind a trusted reverse proxy; default/false for direct |
| `UPLOAD_DIR` | **Absolute** path on persistent private disk (e.g. `/var/data/bizflow-uploads`), never publicly served |
| `API_RATE_LIMIT_MAX` | `/api/*` requests per IP per 15 min (default 1000) |
| `AUTH_RATE_LIMIT_MAX` | login/register requests per IP per 15 min (default 30) |
| `NOTIFICATION_RETENTION_DAYS` | Manual cleanup threshold (default 90) |
| `AUDIT_LOG_RETENTION_DAYS` | Manual cleanup threshold (default 365) |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used **only** by `npm run seed` on a brand-new empty DB; never commit |

Generate a secret:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Frontend `bizflow-client` (build-time)
| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://<api-host>/api` (no trailing slash; read at build time — redeploy after changing) |

Only public non-secret configuration belongs in `VITE_*`; Vite embeds it into browser JS. `.env.example` files in both packages contain placeholders only.

---

## 3. Database Setup (Atlas/TLS)

1. Create Atlas cluster (M10+ recommended for production backups; M0 for low-scale/staging).
2. Create a dedicated DB user with read/write scoped to `bizflow` and a strong password (URL-encode special chars).
3. Add backend egress IPs to Network Access; avoid permanent `0.0.0.0/0`.
4. Copy TLS `mongodb+srv://...` URI, append `/bizflow?retryWrites=true&w=majority`.
5. Verify connection/index initialization by starting backend (`connectDB` awaits model/index initialization before listening).

---

## 4. Deploy Backend

1. Deploy `bizflow-server` (Render Web Service or equivalent).
   - Build: `npm ci`
   - Start: `npm start` (`node server.js`)
   - Health check path: `/api/health`
2. Mount persistent private disk at `/var/data/bizflow-uploads`; set `UPLOAD_DIR` to that absolute path.
   - Without persistent storage, uploaded documents are lost on deploy/restart.
   - Production startup warns if `UPLOAD_DIR` is unset or relative.
3. Set backend environment variables (§2). Ensure `CLIENT_URL` is the exact final HTTPS frontend origin.
4. Verify:
   - `GET https://<api-host>/api/health` → HTTP 200 `{status:"ok", database:"connected"}` (HTTP 503 degraded if DB unavailable).
   - Helmet security headers present; rate-limit headers present.
   - `GET https://<api-host>/uploads` returns 404 (uploads are never public).
   - `GET https://<api-host>/api/admin/users` unauthenticated → 401; as business/officer → 403.

Server supports graceful shutdown on `SIGINT`/`SIGTERM`, stops accepting connections, closes MongoDB and exits.

---

## 5. Frontend Build & Deploy

1. Install and build:
   ```bash
   cd bizflow-client
   npm ci
   # set VITE_API_URL=https://<api-host>/api in your CI/host environment
   npm run build
   ```
   Output is `dist/`. Build has route-level lazy chunks; main `index` about 319 kB minified (~103 kB gzip).
2. Deploy `dist/` to Vercel (root directory `bizflow-client`, framework Vite, build `npm run build`, output `dist`) or Nginx. `vercel.json` provides SPA fallback; Nginx should use `try_files $uri /index.html;`.
3. Set Vercel `VITE_API_URL` to backend URL ending `/api`, then redeploy.
4. Update backend `CLIENT_URL` to exact Vercel/custom HTTPS domain; backend will redeploy/restart.
5. Verify deep-link refresh works (`/login`, `/business/applications`, `/admin/reports`) and no console/CORS errors.

---

## 6. First-Run Admin (Fresh Empty DB Only)

> Never seed over existing live data. Stop if `bizflow` already contains real users/applications.

For a brand-new empty production DB, run seed once with temporary env vars:
```bash
cd bizflow-server
ADMIN_NAME="..." ADMIN_EMAIL="..." ADMIN_PASSWORD="..." npm run seed
```
Then immediately: sign in, change the admin password under **Admin → My Profile**, review/replace demo departments and approval catalogue entries. Public registration creates Business Owner accounts only; Officer/Admin accounts are created by an Admin in **Manage Users**.

---

## 7. Post-Deployment Verification Checklist

- [ ] `/api/health` 200 connected; HTTPS valid; no console/CORS errors.
- [ ] Register/login/logout; HttpOnly Secure cookie set; refresh keeps session; deactivation blocks access.
- [ ] Business Owner creates business, discovers approval, creates draft, uploads PDF, submits, sees tracking, responds to correction, resubmits; notifications/timeline update.
- [ ] Officer reviews assigned only, verifies/previews document, requests correction, approves and rejects with reason; private notes not visible to business.
- [ ] Admin manages users/officers/departments/approvals/categories/workflows/announcements; assigns compatible officer; finalised applications cannot be reassigned; reports/audit date filters & pagination work; settings save.
- [ ] Compliance record created on approval; renewal extends expiry once; rejected renewal leaves expiry unchanged; deactivated approval still allows renewal of existing non-expired record.
- [ ] Documents: download/preview authorized only; other owner/business denied; no public `/uploads` access.
- [ ] Restart backend service; confirm uploaded document still downloads (persistent disk check).
- [ ] Security sanity: unauth `/api/admin/users` 401; business/officer on admin endpoint 403; invalid JWT/session rejected; rate limiting active.
- [ ] Responsive at mobile/tablet/desktop; manual screen-reader/keyboard/cross-browser check.
- [ ] Backups scheduled and visible.

---

## 8. Backup & Restore Procedure

### MongoDB
- **Atlas production:** enable Cloud Backup / Continuous Backup; test restore on a separate staging cluster/database.
- **Manual dump (store encrypted outside repo):**
  ```bash
  mongodump --uri="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/bizflow" --archive=/secure/backups/bizflow-$(date +%F).archive --gzip
  ```
- **Restore rehearsal (never directly over production without approval):**
  ```bash
  # restore into isolated staging database name by using a separate URI/database
  mongorestore --uri="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/bizflow_restore_test" --archive=/secure/backups/bizflow-YYYY-MM-DD.archive --gzip --nsFrom="bizflow.*" --nsTo="bizflow_restore_test.*"
  ```
  Verify counts, key documents, references, indexes and app smoke tests against the restored clone before switching.
- Never run seed/migration scripts against production without an explicit approved procedure and fresh verified backup.

### Uploaded documents
- Back up persistent disk (`UPLOAD_DIR`) on a schedule (host disk snapshots or encrypted object storage sync). Restore images/files with matching DB document metadata (`storedFileName`/`filePath`).
- Never expose the uploads path publicly.

### Index verification (read-only after deploy)
```js
// node --input-type=module (with MONGO_URI env set)
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGO_URI);
const db = mongoose.connection.db;
for (const name of ['users','applications','documents','compliancerecords','notifications','auditlogs','settings']) {
  console.log(name, (await db.collection(name).indexes()).map((i) => `${i.name || JSON.stringify(i.key)}${i.unique ? ' (unique)' : ''}`));
}
await mongoose.disconnect();
```
Expected notable indexes: unique `users.email`, unique `applications.applicationNumber`, compliance `{business, approval}` (non-unique until F-02/F-01 decision), document/application/notification role query indexes.

### Migration procedure for pending data decisions
1. Obtain written business/admin decision for duplicate compliance records/officer departments (§ preceding reports).
2. Take fresh verified backup outside repo; record checksums.
3. Copy `bizflow` into isolated rehearsal DB (e.g. `bizflow_migration_rehearsal`) read-only from source (do not write original).
4. Apply proposed canonical merge/archive/re-pointing + legacy history backfill on rehearsal DB; preserve all applications, documents, notifications, audit logs and relationships.
5. Validate counts, references, owner views, officer/admin views, renewal behavior, and audit immutability; rehearse unique index creation only after duplicate cleanup.
6. After explicit approval, apply same reviewed script to original; re-verify; retain backup for rollback window.
7. Only then implement/enable F-01 prevention rule and add unique `{business, approval}` index if chosen.

---

## 9. Rollback Procedure

- **Frontend rollback:** in Vercel promote previous deployment (or redeploy previous `dist/` build). No data change.
- **Backend rollback:** redeploy previous known-good release. All changes in the final pass are additive/backward compatible: optional `officerNotes.officerDepartment`, `GET /api/applications/summary`, optional pagination/priority query params, and UI-side pagination/detail fallback; rolling back code does not corrupt existing data.
- **Database rollback (only after approved change/migration):**
  1. Stop writes/maintenance if applicable.
  2. Restore verified backup into a new/clone database (`mongorestore` with `--nsFrom`/`--nsTo`).
  3. Validate counts, indexes, references, and app checks on clone.
  4. Only after validation, point `MONGO_URI` to restore DB (or restore in place only per approved procedure) and restart backend.
  5. Restore uploads from the matching disk/object backup snapshot.
- **Secrets/session rollback:** rotating `JWT_SECRET` invalidates all active sessions immediately; users sign in again.

---

## 10. CI/CD

`.github/workflows/ci.yml` runs on push/PR to `main`/`master`:
- Backend job (Ubuntu, MongoDB 7 service): `npm ci` in `bizflow-server` → `npm audit --omit=dev --audit-level=high` → `npm test` against isolated `bizflow_ci_test`.
- Frontend job: `npm ci` in `bizflow-client` → `npm audit --omit=dev --audit-level=high` → `npm run test:unit` → `npm run build`.

Local commands verified. **GitHub Actions execution has not been observed** (repo not pushed in this environment). Push with authorization and verify workflow run before relying on CI status. Browser E2E suites are currently run locally against isolated DB/Chrome; extending CI with E2E requires adding a headless browser/service + isolated seeded DB job.

---

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Login succeeds, next API call 401 | Cross-site cookie blocked | `COOKIE_SAMESITE=none`, HTTPS both sides, exact `CLIENT_URL` |
| CORS/403 origin error | `CLIENT_URL` mismatch | Exact HTTPS origin, no trailing slash |
| Frontend calls wrong API | Missing/wrong `VITE_API_URL` | Set `https://<api>/api`, rebuild/redeploy |
| Refresh 404 | SPA rewrite missing | Ensure `vercel.json`/Nginx fallback |
| Uploads vanish after deploy | Ephemeral FS | Mount persistent disk, absolute `UPLOAD_DIR` |
| Backend exits at startup | Env validation | Fix `JWT_SECRET`, `MONGO_URI`, `CLIENT_URL`, `TRUST_PROXY`; check logs |
| `/api/health` 503 | DB disconnected/TLS/IP issue | Check Atlas access, URI credentials/timeout |
| All users 429 together behind proxy | `TRUST_PROXY=false` | Set `TRUST_PROXY=true` / hop count only behind trusted proxy |

---

## 12. Operations & Security Checklist

- Keep `.env`, `uploads/`, `backups/` out of Git; rotate secrets only via host dashboards.
- Move `bizflow-server/backups/` PII folder outside workspace (F-03).
- Run `npm run cleanup:dry` before any retention cleanup; unread notifications and broadcasts are never deleted.
- Monitor health endpoint, disk usage for `UPLOAD_DIR`, DB backups, error logs.
- Complete manual accessibility/cross-browser/device UAT before production sign-off.

*End of BIZFLOW_FINAL_DEPLOYMENT_GUIDE.md*
