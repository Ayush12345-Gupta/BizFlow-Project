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
const DEPARTMENT_NAME = 'Municipal Corporation / Local Body (Demo)';
const APPROVAL_NAME = `E2E Rejection Approval ${RUN_ID}`;
const BUSINESS_NAME = `E2E Rejection Business ${RUN_ID}`;
const OWNER_EMAIL = `bizflow.e2e.rejection.owner.${RUN_ID}@gmail.com`;
const OWNER_PASSWORD = 'rj1';
const OTHER_OWNER_EMAIL = `bizflow.e2e.rejection.other.${RUN_ID}@gmail.com`;
const OTHER_OWNER_PASSWORD = 'rj2';
const OFFICER_EMAIL = `bizflow.e2e.rejection.officer.${RUN_ID}@gmail.com`;
const OFFICER_PASSWORD = 'rj3';
const OFFICER_NAME = `E2E Rejection Officer ${RUN_ID}`;
const REJECTION_REASON = `Missing eligibility evidence for E2E rejection ${RUN_ID}.`;
const INTERNAL_REJECTION_NOTE = `Private rejection assessment ${RUN_ID}.`;
const PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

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

async function step(name, fn) {
  process.stdout.write(`- ${name}... `);
  await fn();
  process.stdout.write('ok\n');
}

async function waitForText(page, text, timeout = 20000) {
  await page.getByText(text).first().waitFor({ state: 'visible', timeout });
}

async function login(page, email, password, destination) {
  await page.goto(`${BASE_URL}/login`);
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.waitForURL(destination, { timeout: 20000 });
}

async function logout(page, selector) {
  const before = page.url();
  await page.locator(selector).click();
  try {
    await page.waitForFunction(() => window.location.pathname === '/login', null, { timeout: 20000 });
  } catch (error) {
    throw new Error(`Logout from ${before} did not reach /login (currently ${page.url()}): ${error.message}`);
  }
}

async function setupRejectionFixture() {
  const adminApi = await request.newContext({ baseURL: BASE_URL });
  const ownerApi = await request.newContext({ baseURL: BASE_URL });
  const otherOwnerApi = await request.newContext({ baseURL: BASE_URL });
  const officerApi = await request.newContext({ baseURL: BASE_URL });
  try {
    const adminLogin = await adminApi.post('/api/auth/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assert.equal(adminLogin.status(), 200, 'Admin login failed for rejection fixture setup');

    const departmentsResponse = await adminApi.get('/api/admin/departments');
    assert.equal(departmentsResponse.status(), 200);
    const department = ((await departmentsResponse.json()).departments || [])
      .find((item) => item.name === DEPARTMENT_NAME);
    assert.ok(department, `Expected department ${DEPARTMENT_NAME}`);

    const officerResponse = await adminApi.post('/api/admin/users', {
      data: {
        name: OFFICER_NAME,
        email: OFFICER_EMAIL,
        password: OFFICER_PASSWORD,
        role: 'officer',
        department: department.id,
      },
    });
    assert.equal(officerResponse.status(), 201, 'Expected rejection fixture officer creation');
    const officer = (await officerResponse.json()).user;

    const approvalResponse = await adminApi.post('/api/admin/approvals', {
      data: {
        name: APPROVAL_NAME,
        department: department.id,
        categories: ['Retail/Shops'],
        status: 'potential',
        shortDescription: 'Rejection fixture for browser E2E.',
        description: 'DEMO DATA fixture created by the isolated E2E suite.',
        eligibility: 'E2E fixture only.',
        requiredDocuments: ['E2E Rejection Doc'],
      },
    });
    assert.equal(approvalResponse.status(), 201);
    const approval = (await approvalResponse.json()).approval;

    const registerResponse = await ownerApi.post('/api/auth/register', {
      data: {
        name: `Rejection Owner ${RUN_ID}`,
        email: OWNER_EMAIL,
        phone: '+91 9000000055',
        role: 'business',
        password: OWNER_PASSWORD,
      },
    });
    assert.equal(registerResponse.status(), 201);
    const ownerLogin = await ownerApi.post('/api/auth/login', {
      data: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    assert.equal(ownerLogin.status(), 200);

    const otherRegister = await otherOwnerApi.post('/api/auth/register', {
      data: {
        name: `Other Rejection Owner ${RUN_ID}`,
        email: OTHER_OWNER_EMAIL,
        phone: '+91 9000000056',
        role: 'business',
        password: OTHER_OWNER_PASSWORD,
      },
    });
    assert.equal(otherRegister.status(), 201);

    const businessResponse = await ownerApi.post('/api/businesses', {
      data: {
        businessName: BUSINESS_NAME,
        category: 'Retail/Shops',
        businessType: 'Sole Proprietorship',
        description: 'Rejection E2E fixture business.',
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pincode: '411001',
        fullAddress: '104 Rejection Street, Pune, Maharashtra 411001',
        registrationNumber: `RJ-E2E-${RUN_ID}`,
      },
    });
    assert.equal(businessResponse.status(), 201);
    const business = (await businessResponse.json()).business;

    const applicationResponse = await ownerApi.post('/api/applications', {
      data: {
        businessId: business.id,
        approvalId: approval.id,
        applicant: {
          fullName: `Rejection Owner ${RUN_ID}`,
          email: OWNER_EMAIL,
          phone: '+91 9000000055',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '104 Rejection Street, Pune, Maharashtra 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'Rejection E2E fixture application.',
        },
      },
    });
    assert.equal(applicationResponse.status(), 201);
    const application = (await applicationResponse.json()).application;

    const uploadResponse = await ownerApi.post(`/api/applications/${application.applicationId}/documents`, {
      multipart: {
        slotId: `req-${approval.id}-0`,
        slotLabel: 'E2E Rejection Doc',
        documentType: 'Supporting Document',
        files: {
          name: 'rejection-fixture.pdf',
          mimeType: 'application/pdf',
          buffer: PDF_BUFFER,
        },
      },
    });
    assert.equal(uploadResponse.status(), 201);

    const submitResponse = await ownerApi.post(`/api/applications/${application.applicationId}/submit`);
    assert.equal(submitResponse.status(), 200);

    const assignResponse = await adminApi.patch(`/api/admin/applications/${application.applicationId}/assign`, {
      data: { officerId: officer.id },
    });
    assert.equal(assignResponse.status(), 200);

    return {
      applicationNumber: application.id,
    };
  } finally {
    await Promise.all([
      adminApi.dispose(),
      ownerApi.dispose(),
      otherOwnerApi.dispose(),
      officerApi.dispose(),
    ]);
  }
}

async function run() {
  const executablePath = chromeCandidates.find((candidate) => fs.existsSync(candidate));
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, baseURL: BASE_URL });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const consoleIssues = [];
  trackConsoleIssues(page, consoleIssues);

  try {
    assert.ok(ADMIN_EMAIL && ADMIN_PASSWORD, 'Set ADMIN_EMAIL/ADMIN_PASSWORD in bizflow-server/.env or E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD.');

    let applicationNumber = '';
    let applicationDetailPath = '';
    await step('fixture application is submitted and assigned to an officer', async () => {
      const fixture = await setupRejectionFixture();
      applicationNumber = fixture.applicationNumber;
      assert.match(applicationNumber, /^BF-/);
    });

    await step('business owner opens the submitted application details', async () => {
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.getByRole('link', { name: 'My Applications' }).click();
      await page.waitForURL(/\/business\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Submitted'));
      await row.getByRole('link', { name: /View details/i }).click();
      await page.waitForURL(/\/business\/applications\//);
      await waitForText(page, applicationNumber);
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Submitted' }).waitFor();
      applicationDetailPath = new URL(page.url()).pathname;
      assert.match(applicationDetailPath, /\/business\/applications\//);
    });

    await step('assigned officer rejects the application with a reason and private note', async () => {
      await logout(page, '.business-logout');
      await login(page, OFFICER_EMAIL, OFFICER_PASSWORD, /\/officer$/);
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();
      await page.getByRole('link', { name: 'Assigned Applications' }).click();
      await page.waitForURL(/\/officer\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      await row.getByRole('link', { name: `Review ${applicationNumber}` }).click();
      await page.waitForURL(/\/officer\/applications\/.+\/review$/);
      await waitForText(page, applicationNumber);

      await page.getByRole('button', { name: /Reject Application/i }).click();
      const confirmForm = page.locator('.officer-confirm-form');
      await confirmForm.locator('textarea').nth(0).fill(REJECTION_REASON);
      await confirmForm.locator('textarea').nth(1).fill(INTERNAL_REJECTION_NOTE);
      await confirmForm.getByRole('button', { name: /Confirm Reject Application/i }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'Rejected saved.' }).waitFor();
      await page.locator('.officer-review-hero-meta .officer-status-badge', { hasText: 'Rejected' }).waitFor();
    });

    await step('business owner sees the rejected status, reason and notification without the private note', async () => {
      await logout(page, '.officer-logout');
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();

      await page.getByRole('link', { name: 'Notifications' }).click();
      await page.waitForURL(/\/business\/notifications$/);
      await waitForText(page, 'Application rejected');

      await page.getByRole('link', { name: 'My Applications' }).click();
      await page.waitForURL(/\/business\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Rejected'));
      await row.getByRole('link', { name: /View details/i }).click();
      await page.waitForURL(/\/business\/applications\//);
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Rejected' }).waitFor();
      await waitForText(page, REJECTION_REASON);
      assert.equal((await page.content()).includes(INTERNAL_REJECTION_NOTE), false, 'Private rejection note leaked to the business owner view');
    });

    await step('another business owner cannot open the copied application details URL', async () => {
      await logout(page, '.business-logout');
      await login(page, OTHER_OWNER_EMAIL, OTHER_OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.goto(`${BASE_URL}${applicationDetailPath}`);
      await waitForText(page, 'Application not found');
      const content = await page.content();
      assert.equal(content.includes(applicationNumber), false, 'Cross-business application details leaked');
      assert.equal(content.includes(BUSINESS_NAME), false, 'Cross-business business details leaked');
      await page.goto(`${BASE_URL}/business`);
      await page.getByRole('heading', { name: 'Overview' }).waitFor();
      await logout(page, '.business-logout');
    });

    await step('admin reports apply a date range filter through the API', async () => {
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.goto(`${BASE_URL}/admin/reports`);
      await page.getByRole('heading', { level: 2, name: 'Reports & analytics' }).waitFor();
      await page.locator('.admin-date-filter').waitFor();
      await page.getByLabel('Report start date').fill('2020-01-01');
      await page.getByLabel('Report end date').fill('2030-12-31');
      const reportResponsePromise = page.waitForResponse((response) => {
        if (response.request().method() !== 'GET') return false;
        const url = new URL(response.url());
        return url.pathname === '/api/admin/reports' && url.searchParams.get('dateFrom') === '2020-01-01';
      }, { timeout: 20000 });
      await page.getByRole('button', { name: 'Apply dates' }).click();
      const reportResponse = await reportResponsePromise;
      assert.equal(reportResponse.status(), 200);
      await page.getByRole('button', { name: 'Clear dates' }).waitFor();
    });

    await step('admin settings save preferences', async () => {
      await page.goto(`${BASE_URL}/admin/settings`);
      await page.getByRole('heading', { level: 2, name: 'Settings' }).waitFor();
      const compactToggle = page.locator('input[name="compactTables"]');
      await compactToggle.waitFor();
      const wasChecked = await compactToggle.isChecked();
      if (wasChecked) await compactToggle.uncheck();
      else await compactToggle.check();
      const saveResponsePromise = page.waitForResponse((response) => (
        response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/admin/settings'
      ), { timeout: 20000 });
      await page.getByRole('button', { name: /Save preferences/i }).click();
      const saveResponse = await saveResponsePromise;
      assert.equal(saveResponse.status(), 200);
      await page.locator('.admin-success').filter({ hasText: 'Preferences saved.' }).waitFor();
      assert.equal(await compactToggle.isChecked(), !wasChecked);
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log(`\nREJECTION & ACCESS E2E PASSED for application ${applicationNumber}`);
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-rejection-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('REJECTION & ACCESS E2E FAILED:', error.message);
    if (pageErrors.length) {
      console.error('Page errors:', pageErrors.map((item) => item.stack || item.message).join('\n'));
    }
    if (consoleIssues.length) {
      console.error('Console errors/warnings:', consoleIssues.join('\n'));
    }
    process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
  }
}

run();
