import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, request } from 'playwright-core';
import { trackConsoleIssues } from './consoleGuard.mjs';

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENV_PATH = path.resolve(TESTS_DIR, '..', '..', 'bizflow-server', '.env');

function readServerEnv(key) {
  if (process.env[key]) return process.env[key];
  try {
    const line = fs.readFileSync(SERVER_ENV_PATH, 'utf8')
      .split(/\r?\n/)
      .find((entry) => entry.trim().startsWith(`${key}=`));
    return line ? line.slice(line.indexOf('=') + 1).trim() : '';
  } catch {
    return '';
  }
}

const BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || readServerEnv('ADMIN_EMAIL');
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || readServerEnv('ADMIN_PASSWORD');
const RUN_ID = Date.now().toString(36);
const OWNER_EMAIL = `bizflow.e2e.responsive.owner.${RUN_ID}@gmail.com`;
const OWNER_PASSWORD = 'r1';
const OFFICER_EMAIL = `bizflow.e2e.responsive.officer.${RUN_ID}@gmail.com`;
const OFFICER_PASSWORD = 'r2';
const OFFICER_NAME = `E2E Responsive Officer ${RUN_ID}`;
const DEPARTMENT_NAME = 'Municipal Corporation / Local Body (Demo)';
const VIEWPORTS = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'tablet', width: 768, height: 1024 },
  { label: 'desktop', width: 1440, height: 1000 },
];

const ROLES = [
  {
    key: 'owner',
    email: OWNER_EMAIL,
    password: OWNER_PASSWORD,
    home: '/business',
    sidebarLabel: 'Business owner navigation',
    logoutSelector: '.business-logout',
    menuSelector: '.business-menu-toggle',
    scrimSelector: '.business-scrim',
    collapseWidth: 700,
    paths: [
      '/business',
      '/business/businesses',
      '/business/approvals',
      '/business/checklist',
      '/business/applications/new',
      '/business/applications',
      '/business/documents',
      '/business/compliance',
      '/business/notifications',
      '/business/profile',
    ],
  },
  {
    key: 'officer',
    email: OFFICER_EMAIL,
    password: OFFICER_PASSWORD,
    home: '/officer',
    sidebarLabel: 'Officer navigation',
    logoutSelector: '.officer-logout',
    menuSelector: '.officer-menu-toggle',
    scrimSelector: '.officer-scrim',
    collapseWidth: 900,
    paths: [
      '/officer',
      '/officer/applications',
      '/officer/reviews',
      '/officer/tasks',
      '/officer/documents',
      '/officer/notifications',
      '/officer/activity',
      '/officer/profile',
      '/officer/settings',
    ],
  },
  {
    key: 'admin',
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    home: '/admin',
    sidebarLabel: 'Admin navigation',
    logoutSelector: '.admin-logout',
    menuSelector: '.admin-menu-toggle',
    scrimSelector: '.admin-scrim',
    collapseWidth: 760,
    paths: [
      '/admin',
      '/admin/applications',
      '/admin/users',
      '/admin/departments',
      '/admin/approvals',
      '/admin/workflows',
      '/admin/reports',
      '/admin/audit-logs',
      '/admin/notifications',
      '/admin/profile',
      '/admin/settings',
    ],
  },
];

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

async function setupAccounts() {
  const api = await request.newContext({ baseURL: BASE_URL });
  try {
    const register = await api.post('/api/auth/register', {
      data: { name: `E2E Responsive Owner ${RUN_ID}`, email: OWNER_EMAIL, phone: '+91 9000000033', password: OWNER_PASSWORD, role: 'business' },
    });
    assert.equal(register.status(), 201, 'Expected responsive owner registration');
    const adminLogin = await api.post('/api/auth/login', { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
    assert.equal(adminLogin.status(), 200);
    const departmentsResponse = await api.get('/api/admin/departments');
    assert.equal(departmentsResponse.status(), 200);
    const department = ((await departmentsResponse.json()).departments || []).find((item) => item.name === DEPARTMENT_NAME);
    assert.ok(department);
    const officerResponse = await api.post('/api/admin/users', {
      data: { name: OFFICER_NAME, email: OFFICER_EMAIL, password: OFFICER_PASSWORD, role: 'officer', department: department.id },
    });
    assert.equal(officerResponse.status(), 201, 'Expected responsive officer account');
  } finally {
    await api.dispose();
  }
}

async function collectOverflow(browser, role, viewport) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, baseURL: BASE_URL });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const issues = [];
  const consoleIssues = [];
  trackConsoleIssues(page, consoleIssues);
  try {
    await page.goto(`${BASE_URL}/login`);
    await page.locator('#login-email').fill(role.email);
    await page.locator('#login-password').fill(role.password);
    await page.getByRole('button', { name: /^Sign In$/i }).click();
    await page.waitForURL(new RegExp(`${role.home}$`));
    await page.locator(`aside[aria-label="${role.sidebarLabel}"]`).waitFor();
    if (viewport.width <= role.collapseWidth) {
      const toggle = page.locator(role.menuSelector);
      if (!(await toggle.isVisible())) {
        issues.push(`${role.key} ${viewport.label}: navigation menu toggle is not visible`);
      } else {
        await toggle.click();
        await page.waitForFunction((label) => {
          const aside = document.querySelector(`aside[aria-label="${label}"]`);
          return aside && aside.getBoundingClientRect().left >= -1;
        }, role.sidebarLabel);
        await page.locator(role.scrimSelector).waitFor({ state: 'visible' });
        await page.locator(`aside[aria-label="${role.sidebarLabel}"] button[aria-label*="Close"]`).first().click();
        await page.waitForFunction((label) => {
          const aside = document.querySelector(`aside[aria-label="${label}"]`);
          return aside && aside.getBoundingClientRect().right <= 1;
        }, role.sidebarLabel);
        await page.locator(role.scrimSelector).waitFor({ state: 'detached' });
      }
    } else {
      const sidebarBox = await page.locator(`aside[aria-label="${role.sidebarLabel}"]`).boundingBox();
      if (!sidebarBox || sidebarBox.x < -1) {
        issues.push(`${role.key} ${viewport.label}: persistent sidebar is not visible`);
      }
    }
    for (const routePath of role.paths) {
      await page.goto(`${BASE_URL}${routePath}`);
      await page.waitForLoadState('networkidle');
      await page.locator('main').waitFor();
      await page.waitForFunction(() => {
        const main = document.querySelector('main');
        if (!main) return false;
        const loading = main.querySelector('.apps-loading, .officer-loading, .admin-empty-state[role="status"]');
        return !loading && main.innerText.trim().length > 0;
      });
      const metrics = await page.evaluate(() => ({
        docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth,
      }));
      if (metrics.docScroll > metrics.docClient + 1) {
        issues.push(`${role.key} ${viewport.label} ${routePath}: document overflow ${metrics.docScroll} > ${metrics.docClient}`);
      }
    }
  } finally {
    await context.close();
  }
  return [...issues, ...consoleIssues.map((item) => `${role.key} ${viewport.label}: console ${item}`)];
}

async function run() {
  const executablePath = chromeCandidates.find((candidate) => fs.existsSync(candidate));
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
  try {
    assert.ok(ADMIN_EMAIL && ADMIN_PASSWORD, 'Set ADMIN_EMAIL/ADMIN_PASSWORD in bizflow-server/.env or E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD.');
    await setupAccounts();
    const issues = [];
    for (const role of ROLES) {
      for (const viewport of VIEWPORTS) {
        process.stdout.write(`- ${role.key} pages at ${viewport.width}px... `);
        const roleIssues = await collectOverflow(browser, role, viewport);
        issues.push(...roleIssues);
        if (roleIssues.length === 0) process.stdout.write('ok\n');
        else {
          process.stdout.write(`${roleIssues.length} issue(s)\n`);
          for (const issue of roleIssues) console.error(`  - ${issue}`);
        }
      }
    }
    assert.deepEqual(issues, [], `Responsive overflow or navigation issues found:\n${issues.join('\n')}`);
    console.log('\nRESPONSIVE SMOKE E2E PASSED');
  } catch (error) {
    console.error('RESPONSIVE SMOKE E2E FAILED:', error.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run();
