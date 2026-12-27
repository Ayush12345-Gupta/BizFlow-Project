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
const APPROVAL_NAME = `E2E Linked Approval ${RUN_ID}`;
const BUSINESS_NAME = `E2E Approval Business ${RUN_ID}`;
const OWNER_EMAIL = `bizflow.e2e.approval.owner.${RUN_ID}@gmail.com`;
const OWNER_PASSWORD = 'a1';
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

async function setupLinkedApproval() {
  const adminApi = await request.newContext({ baseURL: BASE_URL });
  const ownerApi = await request.newContext({ baseURL: BASE_URL });
  try {
    const adminLogin = await adminApi.post('/api/auth/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assert.equal(adminLogin.status(), 200);
    const departmentsResponse = await adminApi.get('/api/admin/departments');
    assert.equal(departmentsResponse.status(), 200);
    const departments = (await departmentsResponse.json()).departments || [];
    const department = departments.find((item) => item.name === DEPARTMENT_NAME);
    assert.ok(department, `Expected ${DEPARTMENT_NAME}`);

    const approvalResponse = await adminApi.post('/api/admin/approvals', {
      data: {
        name: APPROVAL_NAME,
        department: department.id,
        categories: ['Retail/Shops'],
        status: 'potential',
        shortDescription: 'Linked approval fixture for catalogue deletion E2E.',
        description: 'DEMO DATA fixture created by the isolated E2E suite.',
        eligibility: 'E2E fixture only.',
        requiredDocuments: ['E2E Approval Doc'],
      },
    });
    assert.equal(approvalResponse.status(), 201);
    const approval = (await approvalResponse.json()).approval;

    const registerResponse = await ownerApi.post('/api/auth/register', {
      data: {
        name: `Approval E2E Owner ${RUN_ID}`,
        email: OWNER_EMAIL,
        phone: '+91 9000000022',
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
        description: 'Linked approval E2E fixture business.',
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pincode: '411001',
        fullAddress: '101 Approval E2E Street, Pune, Maharashtra 411001',
        registrationNumber: `APPR-E2E-${RUN_ID}`,
      },
    });
    assert.equal(businessResponse.status(), 201);
    const business = (await businessResponse.json()).business;

    const applicationResponse = await ownerApi.post('/api/applications', {
      data: {
        businessId: business.id,
        approvalId: approval.id,
        applicant: {
          fullName: `Approval E2E Owner ${RUN_ID}`,
          email: OWNER_EMAIL,
          phone: '+91 9000000022',
          designation: 'Owner',
          idType: 'PAN (demo)',
          idNumber: 'ABCDE1234F',
          correspondenceAddress: '101 Approval E2E Street, Pune, Maharashtra 411001',
        },
        formValues: {
          applicationPurpose: 'New approval / registration',
          outletType: 'Single shop',
          operationalNotes: 'Complete fixture application linked to the approval catalogue entry.',
        },
      },
    });
    assert.equal(applicationResponse.status(), 201);
    const application = (await applicationResponse.json()).application;

    const uploadResponse = await ownerApi.post(`/api/applications/${application.applicationId}/documents`, {
      multipart: {
        slotId: `req-${approval.id}-0`,
        slotLabel: 'E2E Approval Doc',
        documentType: 'Supporting Document',
        files: {
          name: 'e2e-approval-doc.pdf',
          mimeType: 'application/pdf',
          buffer: PDF_BUFFER,
        },
      },
    });
    assert.equal(uploadResponse.status(), 201);

    const submitResponse = await ownerApi.post(`/api/applications/${application.applicationId}/submit`);
    assert.equal(submitResponse.status(), 200);

    return approval;
  } finally {
    await adminApi.dispose();
    await ownerApi.dispose();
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

    let linkedApproval = null;
    await step('fixture application is linked to a new approval entry', async () => {
      linkedApproval = await setupLinkedApproval();
      assert.ok(linkedApproval?.id);
    });

    await step('deleting a linked approval deactivates it in the UI and keeps the purpose selector accurate', async () => {
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.getByRole('link', { name: 'Approval Catalogue' }).click();
      await page.waitForURL(/\/admin\/approvals$/);
      await page.getByRole('heading', { level: 2, name: 'Approval catalogue' }).waitFor();
      const row = page.locator('.admin-table tbody tr', { hasText: APPROVAL_NAME }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Potential match'));

      let confirmMessage = '';
      page.once('dialog', async (confirmDialog) => {
        confirmMessage = confirmDialog.message();
        await confirmDialog.accept();
      });
      const deleteResponsePromise = page.waitForResponse((response) => (
        response.request().method() === 'DELETE'
        && new URL(response.url()).pathname === `/api/admin/approvals/${linkedApproval.id}`
      ), { timeout: 20000 });
      const refreshResponsePromise = page.waitForResponse((response) => (
        response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/admin/approvals'
      ), { timeout: 20000 });

      await page.getByRole('button', { name: `Delete ${APPROVAL_NAME}` }).click();
      const deleteResponse = await deleteResponsePromise;
      assert.equal(deleteResponse.status(), 200);
      const deleteBody = await deleteResponse.json();
      assert.equal(deleteBody.deactivated, true, 'Linked approval should be deactivated, not deleted');
      assert.equal((await refreshResponsePromise).status(), 200);
      assert.match(confirmMessage, /deactivated instead of deleted/i);
      await page.locator('.admin-success').filter({ hasText: 'was deactivated because linked applications exist' }).waitFor();

      const retainedRow = page.locator('.admin-table tbody tr', { hasText: APPROVAL_NAME }).first();
      await retainedRow.waitFor();
      const statusBadge = retainedRow.locator('.admin-status');
      assert.equal((await statusBadge.innerText()).trim(), 'Inactive');
      assert.ok((await statusBadge.getAttribute('class')).includes('admin-status--inactive'));

      await page.locator('.admin-toolbar label:has-text("Status") select').selectOption('inactive');
      await page.locator('.admin-table tbody tr', { hasText: APPROVAL_NAME }).first().waitFor();
      await page.locator('.admin-toolbar label:has-text("Status") select').selectOption('all');

      await page.getByRole('button', { name: `Edit ${APPROVAL_NAME}` }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit approval entry' });
      await dialog.waitFor();
      assert.equal(await dialog.locator('label:has-text("Catalogue status") select').inputValue(), 'inactive');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log('\nAPPROVAL CATALOGUE E2E PASSED');
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-approval-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('APPROVAL CATALOGUE E2E FAILED:', error.message);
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
