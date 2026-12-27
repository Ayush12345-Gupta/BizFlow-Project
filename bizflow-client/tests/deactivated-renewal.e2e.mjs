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
const APPROVAL_NAME = `E2E Deactivated Renewal Approval ${RUN_ID}`;
const BUSINESS_NAME = `E2E Deactivated Renewal Business ${RUN_ID}`;
const OWNER_EMAIL = `bizflow.e2e.deactivated.owner.${RUN_ID}@gmail.com`;
const OWNER_PASSWORD = 'dr1';
const OFFICER_EMAIL = `bizflow.e2e.deactivated.officer.${RUN_ID}@gmail.com`;
const OFFICER_PASSWORD = 'dr2';
const OFFICER_NAME = `E2E Deactivated Renewal Officer ${RUN_ID}`;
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

async function login(page, email, password, destination) {
  await page.goto(`${BASE_URL}/login`);
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.waitForURL(destination, { timeout: 20000 });
}

async function setupDeactivatedRenewal() {
  const adminApi = await request.newContext({ baseURL: BASE_URL });
  const ownerApi = await request.newContext({ baseURL: BASE_URL });
  const officerApi = await request.newContext({ baseURL: BASE_URL });
  try {
    const adminLogin = await adminApi.post('/api/auth/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assert.equal(adminLogin.status(), 200, 'Admin login failed for deactivated-renewal setup');

    const departmentsResponse = await adminApi.get('/api/admin/departments');
    assert.equal(departmentsResponse.status(), 200);
    const departments = (await departmentsResponse.json()).departments || [];
    const department = departments.find((item) => item.name === DEPARTMENT_NAME);
    assert.ok(department, `Expected ${DEPARTMENT_NAME}`);

    const officerResponse = await adminApi.post('/api/admin/users', {
      data: {
        name: OFFICER_NAME,
        email: OFFICER_EMAIL,
        password: OFFICER_PASSWORD,
        role: 'officer',
        department: department.id,
      },
    });
    assert.equal(officerResponse.status(), 201, 'Expected officer creation for deactivated-renewal fixture');
    const officer = (await officerResponse.json()).user;

    const approvalResponse = await adminApi.post('/api/admin/approvals', {
      data: {
        name: APPROVAL_NAME,
        department: department.id,
        categories: ['Retail/Shops'],
        status: 'potential',
        shortDescription: 'Deactivated renewal fixture for browser E2E.',
        description: 'DEMO DATA fixture created by the isolated E2E suite.',
        eligibility: 'E2E fixture only.',
        requiredDocuments: ['E2E Renewal Doc'],
      },
    });
    assert.equal(approvalResponse.status(), 201);
    const approval = (await approvalResponse.json()).approval;

    const registerResponse = await ownerApi.post('/api/auth/register', {
      data: {
        name: `Deactivated Renewal Owner ${RUN_ID}`,
        email: OWNER_EMAIL,
        phone: '+91 9000000044',
        role: 'business',
        password: OWNER_PASSWORD,
      },
    });
    assert.equal(registerResponse.status(), 201);
    const ownerLogin = await ownerApi.post('/api/auth/login', {
      data: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    assert.equal(ownerLogin.status(), 200);

    const businessResponse = await ownerApi.post('/api/businesses', {
      data: {
        businessName: BUSINESS_NAME,
        category: 'Retail/Shops',
        businessType: 'Sole Proprietorship',
        description: 'Deactivated renewal E2E fixture business.',
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pincode: '411001',
        fullAddress: '102 Deactivated Renewal Street, Pune, Maharashtra 411001',
        registrationNumber: `DR-E2E-${RUN_ID}`,
      },
    });
    assert.equal(businessResponse.status(), 201);
    const business = (await businessResponse.json()).business;

    const applicationResponse = await ownerApi.post('/api/applications', {
      data: {
        businessId: business.id,
        approvalId: approval.id,
        applicant: {
          fullName: `Deactivated Renewal Owner ${RUN_ID}`,
          email: OWNER_EMAIL,
          phone: '+91 9000000044',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '102 Deactivated Renewal Street, Pune, Maharashtra 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'Deactivated renewal E2E fixture application.',
        },
      },
    });
    assert.equal(applicationResponse.status(), 201);
    const application = (await applicationResponse.json()).application;

    const uploadResponse = await ownerApi.post(`/api/applications/${application.applicationId}/documents`, {
      multipart: {
        slotId: `req-${approval.id}-0`,
        slotLabel: 'E2E Renewal Doc',
        documentType: 'Supporting Document',
        files: {
          name: 'deactivated-renewal.pdf',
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

    const officerLogin = await officerApi.post('/api/auth/login', {
      data: { email: OFFICER_EMAIL, password: OFFICER_PASSWORD },
    });
    assert.equal(officerLogin.status(), 200);

    const approveResponse = await officerApi.patch(`/api/officer/applications/${application.applicationId}/status`, {
      data: { status: 'approved', reason: 'Approved for deactivated renewal E2E.' },
    });
    assert.equal(approveResponse.status(), 200);
    const approvedApplication = (await approveResponse.json()).application;
    assert.ok(approvedApplication.complianceRecordId, 'Approval should create a compliance record');

    const deactivateResponse = await adminApi.delete(`/api/admin/approvals/${approval.id}`);
    assert.equal(deactivateResponse.status(), 200);
    assert.equal((await deactivateResponse.json()).deactivated, true, 'Linked approval should be deactivated');

    return {
      approvalId: approval.id,
      businessId: business.id,
      complianceRecordId: approvedApplication.complianceRecordId,
    };
  } finally {
    await Promise.all([adminApi.dispose(), ownerApi.dispose(), officerApi.dispose()]);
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

    let setup = null;
    await step('fixture approval is approved, compliance is created, and the approval is deactivated', async () => {
      setup = await setupDeactivatedRenewal();
      assert.ok(setup?.approvalId && setup?.complianceRecordId);
    });

    await step('owner starts a renewal against the deactivated approval with the renewal-only banner', async () => {
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.locator('aside[aria-label="Business owner navigation"]').getByRole('link', { name: 'Compliance & Renewals' }).click();
      await page.waitForURL(/\/business\/compliance$/);
      await page.locator('#compliance-title').waitFor();

      const row = page.locator('.compliance-table tbody tr', { hasText: BUSINESS_NAME })
        .filter({ hasText: APPROVAL_NAME })
        .first();
      await row.waitFor();
      await row.locator('.compliance-renew-button').click();
      await page.waitForURL(/\/business\/applications\/new\?/);

      const banner = page.locator('.new-app-demo-banner', { hasText: 'Deactivated approval (renewal only).' });
      await banner.waitFor();
      await page.waitForFunction((expected) => {
        const label = [...document.querySelectorAll('label')]
          .find((item) => /Approval \/ licence/i.test(item.textContent || ''));
        const select = label?.querySelector('select');
        return Boolean(select) && select.value === expected;
      }, setup.approvalId);

      const businessSelect = page.locator('label:has-text("Registered business") select');
      assert.equal(await businessSelect.inputValue(), setup.businessId);
      const purposeValue = await page.locator('label:has-text("Application purpose") select').inputValue();
      assert.match(purposeValue, /Renewal/i);
      assert.equal(await page.locator('.compliance-error').count(), 0);
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log('\nDEACTIVATED APPROVAL RENEWAL E2E PASSED');
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-deactivated-renewal-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('DEACTIVATED APPROVAL RENEWAL E2E FAILED:', error.message);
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
