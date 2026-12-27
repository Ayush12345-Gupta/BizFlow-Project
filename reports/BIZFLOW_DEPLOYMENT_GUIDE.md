# BizFlow — Complete Production Deployment Guide

This guide walks you through deploying **BizFlow** step by step, in plain language, from pre-deployment checks to going live, verifying everything, and maintaining backups.

> **Recommended setup (easiest & most reliable):**
> - **Database:** MongoDB Atlas (managed cloud MongoDB with TLS & backups)
> - **Backend API (`bizflow-server`):** Render (Node.js web service with a **persistent disk** for uploaded documents)
> - **Frontend (`bizflow-client`):** Vercel (static Vite build; `vercel.json` SPA rewrites are already included)
>
> You can also deploy on Railway, DigitalOcean, Fly.io, AWS, or a VPS — all environment variables and requirements stay identical.

> **Latest verified status (2026-12-27):** Backend **110/110** tests passed (`bizflow_test`; includes HTTP 429 rate-limit, internal-note snapshot, upload-rollback, and >500-application pagination/priority regressions), frontend **11/11** unit tests passed, **7/7** browser E2E suites passed against isolated `bizflow_e2e_verify`, production build passed (main `index` 319.40 kB / 102.68 kB gzip), `npm audit --omit=dev` reports **0 vulnerabilities** on backend and frontend, and no automated verification wrote to the original `bizflow` database. For the complete production deployment procedure, backup/restore/rollback, index verification and migration procedure, use **`BIZFLOW_FINAL_DEPLOYMENT_GUIDE.md`**. Full evidence: `BIZFLOW_PRODUCTION_READINESS_REPORT.md`, `BIZFLOW_FINAL_TEST_REPORT.md`, `BIZFLOW_FINAL_PENDING_WORK_REPORT.md`, `BIZFLOW_HISTORICAL_AUDIT_RECONCILIATION.md`, `BIZFLOW_FINAL_COMPLETION_REPORT.md`, `BIZFLOW_FINAL_SECURITY_AUDIT.md`, `BIZFLOW_E2E_TEST_REPORT.md`, `BIZFLOW_DATABASE_AUDIT_REPORT.md`.

---

## Architecture Overview

```text
User Browser (HTTPS)
   │
   ▼
Vercel (bizflow-client — React + Vite static build)
   │   VITE_API_URL=https://your-api.onrender.com/api
   ▼
Render (bizflow-server — Node.js + Express API)
   ├── TRUST_PROXY=true      (Render terminates TLS at its proxy)
   ├── COOKIE_SAMESITE=none  (required when frontend & API are on different domains)
   ├── UPLOAD_DIR=/var/data/bizflow-uploads  (private persistent disk — never public)
   │
   ▼
MongoDB Atlas (TLS connection string: mongodb+srv://...)
```

---

## Step 1: Pre-Deployment Checklist (Do This First)

Before deploying, check these items on your machine:

1. **Resolve open manual decisions** (from `BIZFLOW_FINAL_COMPLETION_REPORT.md` §5 and `BIZFLOW_DATABASE_AUDIT_REPORT.md`):
   - **Legacy backup folder (F-03):** Move `bizflow-server/backups/` to safe encrypted storage outside your repo (it is already in `.gitignore`, so it will not be pushed to Git).
   - **Legacy active officer (`6b2ac2dac83fd07f8ed7bf73`, F-05):** Assign an active department or deactivate it in **Admin → Manage Users** if migrating existing data.
   - **Duplicate compliance records (D-13 / F-02):** Only merge/archive after taking a backup and deciding which record is canonical; the original database is untouched pending that decision.
   - **F-01 duplicate-creation prevention:** add the existing-record guard/unique `{business, approval}` index only after the F-02 decision and cleanup.
2. **Verify your local repo is clean:**
   - Never commit `.env` files, `uploads/`, or `backups/`.
   - All `.env.example` files contain placeholders only — keep real secrets solely in your hosting dashboard.
3. **Run automated checks locally (optional — also runs in GitHub Actions):**
   ```bash
   # Backend (requires local MongoDB running; always uses isolated bizflow_test)
   cd bizflow-server
   npm test

   # Frontend
   cd ../bizflow-client
   npm run test:unit
   npm run build
   ```
   > **Note:** `bizflow-server` tests refuse to run against the real `bizflow` database. Never set `TEST_MONGO_URI` to your production database.

---

## Step 2: Push Code to GitHub

If your project is not yet on GitHub:

```bash
cd /path/to/bizflow
git init
git add .
git status   # DOUBLE-CHECK: no .env, no uploads/, no backups/ listed!
git commit -m "Initial production-ready BizFlow commit"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

Once pushed, `.github/workflows/ci.yml` automatically runs backend tests (with an isolated MongoDB 7 container), frontend unit tests, and the Vite production build on every push/PR.

---

## Step 3: Set Up MongoDB Atlas (Database)

1. Sign in to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) and create a **Cluster** (Free M0 works for testing; M10+ recommended for production with automated backups).
2. **Create a database user:**
   - Go to **Database Access → Add New Database User**.
   - Choose **Password** authentication.
   - Save the username and a strong random password.
   - Grant **Read and write to any database** (or scoped to your `bizflow` database).
3. **Allow network access:**
   - Go to **Network Access → Add IP Address**.
   - Add your backend host's outbound IP addresses (or `0.0.0.0/0` **temporarily** if your host uses dynamic IPs; tighten later with static egress IPs / PrivateLink).
4. **Copy your connection string:**
   - Go to **Database → Connect → Drivers → Node.js**.
   - Copy the `mongodb+srv://...` URI and add `/bizflow` before the `?`:
     ```text
     mongodb+srv://<DB_USER>:<DB_PASSWORD>@<cluster>.mongodb.net/bizflow?retryWrites=true&w=majority
     ```
   - URL-encode special characters in `<DB_PASSWORD>` (e.g., `@` → `%40`, `#` → `%23`).
5. **Backups:** On M10+ clusters, enable **Cloud Backup / Continuous Backup**. On M0, schedule periodic `mongodump` exports to encrypted external storage (see Step 9).

---

## Step 4: Generate a Strong Production `JWT_SECRET`

Run this in any terminal and copy the output (never reuse development secrets or placeholder strings like `replace_with_...` — the server **rejects** weak/placeholder secrets in production):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Keep this secret handy for Step 5.

---

## Step 5: Deploy the Backend (`bizflow-server`) on Render

1. Sign in to [Render](https://render.com) → **New → Web Service** → connect your GitHub repository.
2. Configure the service:
   - **Name:** `bizflow-api` (or any name you like)
   - **Root Directory:** `bizflow-server`
   - **Runtime:** `Node` (Node 20+ recommended)
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. **Attach a Persistent Disk (CRITICAL for uploaded documents — D-02):**
   - Go to your service → **Disks → Add Disk**.
   - **Name:** `bizflow-uploads`
   - **Mount Path:** `/var/data/bizflow-uploads`
   - **Size:** `1 GB` or larger depending on expected uploads.
   - Without a persistent disk, **every restart or redeploy deletes all uploaded PDFs/images**.
   - *Note:* BizFlow serves uploaded files **only** through authenticated API endpoints (`/api/documents/:id/download`), never as a public folder.
4. **Set Environment Variables** (Render → **Environment**):

| Variable | Example / Required Value | Why |
|---|---|---|
| `NODE_ENV` | `production` | Enables secure cookies, hides 500 stack traces, enforces HTTPS origin & secret checks |
| `PORT` | *(leave unset on Render — Render injects it automatically)* | Server port |
| `MONGO_URI` | `mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/bizflow?retryWrites=true&w=majority` | MongoDB Atlas TLS connection string |
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | `10000` | Startup DB timeout (ms) |
| `JWT_SECRET` | *(48-byte hex from Step 4)* | Required, ≥32 chars, no placeholder words |
| `JWT_EXPIRES_IN` | `7d` | Token & "Remember me" cookie lifetime |
| `CLIENT_URL` | `https://your-app.vercel.app` | **Exact** frontend origin(s), HTTPS only, no trailing slash. Comma-separate multiple origins if using a custom domain. *(You'll update this right after Step 6 if needed.)* |
| `UPLOAD_DIR` | `/var/data/bizflow-uploads` | **Absolute path** on persistent disk (startup warns if relative/unset in production) |
| `COOKIE_SAMESITE` | `none` | Required when frontend (`vercel.app`) and API (`onrender.com`) are on different domains. Use `lax` only if both share the same root site (e.g. `app.example.com` + `api.example.com`). |
| `TRUST_PROXY` | `true` | Required on Render/reverse proxies so rate limiting sees the real client IP. Leave `false` if exposing Node directly without a proxy. |
| `API_RATE_LIMIT_MAX` | `1000` | Max `/api/*` requests per IP per 15 min |
| `AUTH_RATE_LIMIT_MAX` | `30` | Max login/register requests per IP per 15 min |
| `NOTIFICATION_RETENTION_DAYS` | `90` | Used only by manual cleanup script |
| `AUDIT_LOG_RETENTION_DAYS` | `365` | Used only by manual cleanup script |

5. Click **Create Web Service** and wait for the deploy to finish.
6. **Verify backend health:**
   Open `https://<your-render-service>.onrender.com/api/health` in your browser. You should see HTTP `200`:
   ```json
   {
     "status": "ok",
     "service": "bizflow-server",
     "database": "connected",
     "timestamp": "..."
   }
   ```
   *(If MongoDB is unreachable, `/api/health` returns HTTP `503` with `"status": "degraded"` and `"database": "disconnected"`.)*

### Startup validation errors (quick fix)
BizFlow intentionally fails fast on bad production config. If the deploy fails at startup, check logs for:
- `JWT_SECRET must be at least 32 characters long` or `placeholder value` → generate a real random secret (Step 4).
- `CLIENT_URL origins must use HTTPS in production` → use `https://...` with **no trailing slash** and no path.
- `MONGO_URI must start with mongodb:// or mongodb+srv://` → check the Atlas URI.
- `Warning: UPLOAD_DIR is not set to an absolute path in production` → set `UPLOAD_DIR=/var/data/bizflow-uploads`.

---

## Step 6: Deploy the Frontend (`bizflow-client`) on Vercel

1. Sign in to [Vercel](https://vercel.com) → **Add New → Project** → select your GitHub repository.
2. Configure build settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `bizflow-client`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - *(SPA routing is already configured in `bizflow-client/vercel.json`, so refreshing `/admin/applications` or `/business/compliance` works out of the box.)*
3. **Add Environment Variable:**
   - **Key:** `VITE_API_URL`
   - **Value:** `https://<your-render-service>.onrender.com/api` *(no trailing slash; MUST end with `/api`)*
   - **Important:** Only public non-secret values belong in `VITE_*` variables — they are embedded into the browser JS bundle. Because `VITE_API_URL` is read at build time, **redeploy the frontend** whenever you change it.
4. Click **Deploy**.
5. Once live, copy your exact Vercel URL (e.g., `https://bizflow-abc123.vercel.app`).
6. **Go back to Render → Environment** and confirm `CLIENT_URL` matches that exact URL (e.g., `https://bizflow-abc123.vercel.app`, no trailing slash). If you updated it, Render will redeploy automatically.

> **Custom domain tip:** If you add a custom domain later (e.g. `https://app.yourdomain.com`), add **both** origins temporarily to `CLIENT_URL` (`https://bizflow-abc123.vercel.app,https://app.yourdomain.com`), then remove the old one once migrated.

---

## Step 7: Create Your First Admin Account (Fresh Production DB Only)

> **STOP — Safety check:** Only run seeding on a **brand-new empty production database**, **never** on a database that already contains live data you want to keep.

If your production database is completely empty:
1. Temporarily set these in a secure one-off shell (pointing to your new empty DB — **never commit them**):
   ```bash
   cd bizflow-server
   # Set MONGO_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD in your environment, then:
   npm run seed
   ```
2. This creates the initial Administrator account (plus clearly labelled demo departments/catalogue entries).
3. **Immediately delete/replace demo catalogue entries** or customize them in **Admin → Approval Catalogue** and **Admin → Manage Departments**, and change the admin password after your first login under **Admin → My Profile**.

If you want to create **only** an admin account without demo data, you can either run a one-time Node script using `models/User.js` or use your Atlas database tools — remember: **public registration (`/register`) creates Business Owner accounts only**, and Officer accounts are created by an Admin in **Admin → Manage Users**.

---

## Step 8: Post-Deployment Verification Checklist

Test every item right after going live (in a normal browser window and an incognito window):

- [ ] `GET https://<api-host>/api/health` returns `200` with `"database": "connected"`.
- [ ] Frontend loads over **HTTPS** with no browser console errors and no CORS errors.
- [ ] Direct visit / page refresh on deep links works (e.g. `/login`, `/business/applications`, `/admin/reports`).
- [ ] **Auth & cookies:**
  - Public registration creates a **Business Owner** account (and rejects `officer`/`admin` roles).
  - Login sets an `HttpOnly`, `Secure` cookie (`bizflow_token`) and redirects to the role's home page.
  - Refreshing the page keeps you logged in.
  - Logout clears the cookie and redirects to `/login`.
- [ ] **Business Owner flow:** Create a business → discover approval → start application → upload a PDF → submit → verify it appears in **My Applications** → open **Documents** and preview/download it.
- [ ] **Admin flow:** Open **Admin → All Applications** → view the application → preview/download its document → assign an active department-compatible officer → check **Reports** date filters and **Audit Logs** pagination.
- [ ] **Officer flow:** Log in as the assigned officer → move application through `Under Review → Correction Required` (verify business sees reason) → after resubmission, `Approved` → verify compliance record appears for business.
- [ ] **Compliance & renewal:** Confirm a deactivated approval still allows renewal of an existing non-expired compliance record with the "Deactivated approval (renewal only)" notice.
- [ ] **Upload persistence check:** Restart the Render service, then confirm the uploaded PDF still previews/downloads properly.
- [ ] **Security sanity check:**
  - Opening `https://<api-host>/uploads` returns `404`.
  - Calling `https://<api-host>/api/admin/users` while logged out returns `401`.
  - Calling `https://<api-host>/api/admin/users` as a Business Owner or Officer returns `403`.

---

## Step 9: Backups, Maintenance & Recovery

### Database backups
- **MongoDB Atlas M10+:** Automated daily snapshots + point-in-time recovery.
- **Manual backup command (store outside your repo in encrypted storage):**
  ```bash
  mongodump --uri="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/bizflow" --out=/secure/path/bizflow-backup-$(date +%F)
  ```
- **Test restores periodically** onto a **separate staging database** (`bizflow_restore_test`), never directly over production.

### Uploaded document backups
- Back up your persistent disk (`/var/data/bizflow-uploads`) regularly — on Render, enable Disk Snapshots or sync periodically to private encrypted object storage (S3/R2/GCS).

### Manual retention cleanup (optional)
BizFlow includes safe preview-first cleanup scripts for old read personal notifications and old audit logs (broadcasts and unread notifications are **never** removed):
```bash
cd bizflow-server
npm run cleanup:dry   # preview what would be removed (makes zero changes)
npm run cleanup       # run only after reviewing dry-run output and backing up
```

### Rotating `JWT_SECRET`
If you ever need to revoke all active sessions immediately, rotate `JWT_SECRET` in your backend environment variables and redeploy. All users will be required to sign in again.

---

## Step 10: Alternative — Single-Server VPS Deployment (Optional)

If you deploy on a Linux VPS (Ubuntu + Nginx + PM2) instead of Render + Vercel:

1. Build frontend: `cd bizflow-client && VITE_API_URL=/api npm run build` → serve `dist/` via Nginx (`try_files $uri /index.html;`).
2. Reverse-proxy `/api` in Nginx to `http://127.0.0.1:5000` with `X-Forwarded-For` and `X-Forwarded-Proto` headers.
3. **Never** add a public `location /uploads` block in Nginx.
4. Enable HTTPS with Let's Encrypt (`certbot --nginx`).
5. Set backend `.env` (outside git, `chmod 600 .env`):
   - `NODE_ENV=production`
   - `CLIENT_URL=https://yourdomain.com`
   - `COOKIE_SAMESITE=lax` (same origin!)
   - `TRUST_PROXY=1` (one Nginx hop in front of Node)
   - `UPLOAD_DIR=/var/lib/bizflow/uploads` (owned by app user, `chmod 700`)
6. Run backend under PM2 or systemd: `pm2 start server.js --name bizflow-api && pm2 save`.

---

## Troubleshooting Quick Reference

| Symptom | Likely Cause | Fix |
|---|---|---|
| Login succeeds, but next API call returns `401` | Cross-site cookie blocked | Set `COOKIE_SAMESITE=none` on backend + ensure both frontend and API use `https://` |
| Browser shows `CORS` error or `403 Request origin is not allowed` | `CLIENT_URL` mismatch | Set `CLIENT_URL` to exact frontend origin (`https://...`, **no trailing slash**) |
| Frontend calls `http://localhost:5000` or `/api` returns 404 HTML | Missing/wrong `VITE_API_URL` | Set `VITE_API_URL=https://<api-host>/api` on Vercel and **redeploy** |
| Page refresh returns `404` on Vercel | Missing SPA rewrite | Confirm `bizflow-client/vercel.json` is committed in the `bizflow-client` root directory |
| Uploaded files disappear after deploy | Ephemeral filesystem | Mount a persistent disk and set absolute `UPLOAD_DIR` |
| Backend exits immediately on startup | Env validation failure | Check deploy logs — fix `JWT_SECRET`, `MONGO_URI`, `CLIENT_URL`, or `TRUST_PROXY` |
| `/api/health` returns `503` | MongoDB disconnected | Check Atlas IP whitelist, DB user credentials, and `MONGO_URI` |
| All users hit `429 Too many requests` together | `TRUST_PROXY` is `false` behind a proxy | Set `TRUST_PROXY=true` (or exact hop count) when behind a reverse proxy |

---

## Production Security Summary

- Always use HTTPS on both frontend and backend.
- Keep `JWT_SECRET` strong, unique, and never in Git or `VITE_*`.
- Keep `UPLOAD_DIR` absolute, persistent, private, and backed up.
- Never trust proxy headers (`TRUST_PROXY=true`) unless a real reverse proxy sits in front of Express.
- Keep `NODE_ENV=production` so stack traces are suppressed and cookies enforce `Secure` + `HttpOnly`.
- Public signup creates Business Owner accounts only; Admin/Officer privileges are strictly server-controlled.
- Keep `bizflow-server/backups/` and any database dumps outside the repository and encrypted.
