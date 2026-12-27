import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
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

const OWNER_EMAIL = `bizflow.e2e.owner.${RUN_ID}@gmail.com`;
const OWNER_PASSWORD = 'e1';
const OWNER_NAME = `E2E Owner ${RUN_ID}`;
const OTHER_OWNER_EMAIL = `bizflow.e2e.other.${RUN_ID}@gmail.com`;
const OTHER_OWNER_PASSWORD = 'e2';
const OTHER_OWNER_NAME = `E2E Other Owner ${RUN_ID}`;
const BUSINESS_NAME = `E2E Supplies ${RUN_ID}`;
const OFFICER_EMAIL = `bizflow.e2e.officer.${RUN_ID}@gmail.com`;
const OFFICER_PASSWORD = 'o1';
const OFFICER_NAME = `E2E Officer ${RUN_ID}`;
const DEPT_OFFICER_EMAIL = `bizflow.e2e.deptofficer.${RUN_ID}@gmail.com`;
const DEPT_OFFICER_PASSWORD = 'd1';
const DEPT_OFFICER_NAME = `E2E Dept Officer ${RUN_ID}`;
const APPROVAL_NAME = 'Local Trade Permission Enquiry (Demo)';
const CATEGORY_NAME = `E2E Category ${RUN_ID}`;
const APPROVAL_ENTRY_NAME = `E2E Approval ${RUN_ID}`;
const PRIVATE_NOTE = `E2E private officer note ${RUN_ID}`;
const CORRECTION_REASON = 'Please upload a clearer corrected copy for verification.';
const OFFICER_REMARK = 'Corrected documents verified.';
const DEPARTMENT_NAME = 'Municipal Corporation / Local Body (Demo)';

const PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);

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

function findBrowser() {
  return chromeCandidates.find((candidate) => fs.existsSync(candidate));
}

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
  await page.locator(selector).click();
  await page.waitForURL(/\/login$/, { timeout: 20000 });
}

function waitForApiResponse(page, method, pathMatcher, timeout = 20000) {
  const matches = typeof pathMatcher === 'string' ? (path) => path === pathMatcher : pathMatcher;
  return page.waitForResponse((response) => (
    response.request().method() === method && matches(new URL(response.url()).pathname)
  ), { timeout }).then((response) => {
    assert.ok(response.ok(), `Expected ${method} ${pathMatcher} to succeed, got ${response.status()}`);
    return response;
  });
}

async function createRequestGate(page, method, pathMatcher) {
  const matches = typeof pathMatcher === 'string' ? (path) => path === pathMatcher : pathMatcher;
  let releaseGate;
  let markBlocked;
  const gate = new Promise((resolve) => { releaseGate = resolve; });
  const blocked = new Promise((resolve) => { markBlocked = resolve; });
  let handled = false;
  const routeMatcher = (url) => matches(url.pathname);
  const handler = async (route) => {
    if (route.request().method() === method && !handled) {
      handled = true;
      markBlocked();
      await gate;
    }
    await route.continue();
  };
  await page.route(routeMatcher, handler);
  return {
    blocked,
    release() { releaseGate(); },
    async unroute() {
      releaseGate();
      await page.unroute(routeMatcher, handler);
    },
  };
}

async function chooseOptionContaining(selectLocator, text) {
  const option = selectLocator.locator('option', { hasText: text }).first();
  await option.waitFor({ state: 'attached', timeout: 20000 });
  const value = await option.getAttribute('value');
  assert.ok(value, `Expected an option containing "${text}"`);
  await selectLocator.selectOption(value);
}

async function run() {
  const executablePath = findBrowser();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    baseURL: BASE_URL,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const consoleIssues = [];
  const expectedBlobErrorUrls = new Set();
  trackConsoleIssues(page, consoleIssues, (entry) => (
    [...expectedBlobErrorUrls].some((url) => entry.includes(url))
  ));

  let applicationNumber = '';
  let renewalNumber = '';
  let documentDownloadUrl = '';
  const e2eState = {};

  try {
    assert.ok(ADMIN_EMAIL && ADMIN_PASSWORD, 'Set ADMIN_EMAIL/ADMIN_PASSWORD in bizflow-server/.env or E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD.');

    await step('favicon is configured and loads successfully', async () => {
      await page.goto(`${BASE_URL}/login`);
      const iconLink = page.locator('link[rel="icon"]').first();
      await iconLink.waitFor({ state: 'attached' });
      const iconHref = await iconLink.getAttribute('href');
      assert.ok(iconHref, 'Expected a configured favicon link');
      const iconResponse = await context.request.get(new URL(iconHref, BASE_URL).toString());
      assert.equal(iconResponse.status(), 200);
      assert.match(iconResponse.headers()['content-type'] || '', /image\/(svg\+xml|x-icon|vnd\.microsoft\.icon|png)/);
      const icoResponse = await context.request.get(`${BASE_URL}/favicon.ico`);
      assert.equal(icoResponse.status(), 200);
      assert.match(icoResponse.headers()['content-type'] || '', /image\/(x-icon|vnd\.microsoft\.icon|png)/);
    });

    await step('register a Business Owner, redirect to login and sign in manually', async () => {
      await page.goto(`${BASE_URL}/register`);
      await page.locator('#register-name').fill(OWNER_NAME);
      await page.locator('#register-email').fill(OWNER_EMAIL);
      await page.locator('#register-phone').fill('+91 9876543210');
      await page.locator('#register-password').fill(OWNER_PASSWORD);
      await page.locator('#register-confirm-password').fill(OWNER_PASSWORD);
      await page.locator('input[name="acceptTerms"]').check();
      await page.getByRole('button', { name: /Create Account/i }).click();
      await page.waitForURL(/\/login$/, { timeout: 20000 });
      await waitForText(page, 'Registration successful! Please log in.');
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.getByRole('heading', { name: 'Overview' }).waitFor();
    });

    await step('reject duplicate registration and invalid credentials', async () => {
      await logout(page, '.business-logout');
      await page.goto(`${BASE_URL}/register`);
      await page.locator('#register-name').fill(OWNER_NAME);
      await page.locator('#register-email').fill(OWNER_EMAIL);
      await page.locator('#register-phone').fill('+91 9876543210');
      await page.locator('#register-password').fill(OWNER_PASSWORD);
      await page.locator('#register-confirm-password').fill(OWNER_PASSWORD);
      await page.locator('input[name="acceptTerms"]').check();
      await page.getByRole('button', { name: /Create Account/i }).click();
      await waitForText(page, 'An account with this email address already exists.');

      await page.goto(`${BASE_URL}/login`);
      await page.locator('#login-email').fill(OWNER_EMAIL);
      await page.locator('#login-password').fill('wrong');
      await page.getByRole('button', { name: /^Sign In$/i }).click();
      await waitForText(page, 'Invalid email or password.');
    });

    await step('log in as the Business Owner, refresh the session and block other role URLs', async () => {
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.reload();
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      assert.match(page.url(), /\/business$/);
      await page.getByRole('heading', { name: 'Overview' }).waitFor();

      await page.goto(`${BASE_URL}/admin`);
      await page.waitForURL(/\/business$/);
      await page.goto(`${BASE_URL}/officer`);
      await page.waitForURL(/\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
    });

    await step('create, edit and verify a Business profile', async () => {
      await page.getByRole('link', { name: 'My Businesses' }).click();
      await page.waitForURL(/\/business\/businesses$/);
      await page.getByRole('button', { name: /Add Business/i }).click();
      await page.locator('#business-name').fill(BUSINESS_NAME);
      await page.locator('#category').selectOption('Retail/Shops');
      await page.locator('#businessType').selectOption({ index: 1 });
      await page.locator('#state').selectOption({ index: 1 });
      await page.locator('#business-district').fill('Pune');
      await page.locator('#business-city').fill('Pune');
      await page.locator('#business-pincode').fill('411001');
      await page.locator('#business-address').fill('101 E2E Street, Pune, Maharashtra 411001');
      await page.locator('#business-registration').fill(`E2E-REG-${RUN_ID}`);
      await page.locator('form.business-form').getByRole('button', { name: /Add Business/i }).click();
      await waitForText(page, `${BUSINESS_NAME} was added.`);
      await page.locator('article.business-profile-card h2', { hasText: BUSINESS_NAME }).waitFor();
    });

    await step('create a draft, upload documents and submit the application', async () => {
      await page.getByRole('link', { name: 'New Application' }).click();
      await page.waitForURL(/\/business\/applications\/new$/);
      await waitForText(page, 'New application');

      const businessSelect = page.locator('label:has-text("Registered business") select');
      await chooseOptionContaining(businessSelect, BUSINESS_NAME);

      const approvalSelect = page.locator('label:has-text("Approval / licence") select');
      await approvalSelect.selectOption({ label: APPROVAL_NAME });
      await waitForText(page, 'Approval-specific details');

      await page.locator('label:has-text("Application purpose") select').selectOption({ label: 'New approval / registration' });
      await page.locator('label:has-text("Business activity / scope notes") textarea').fill('E2E retail shop application with detailed operational scope notes.');
      await page.locator('label:has-text("Outlet type") select').selectOption({ index: 1 });

      // Save a draft first to exercise the draft update path.
      await page.getByRole('button', { name: /Save as draft/i }).click();
      await waitForText(page, 'Your draft has been saved');
      await page.getByRole('button', { name: /Start another application/i }).click();
      await waitForText(page, 'Business & approval details');

      // Create the real application for submission.
      const businessSelect2 = page.locator('label:has-text("Registered business") select');
      await chooseOptionContaining(businessSelect2, BUSINESS_NAME);
      const approvalSelect2 = page.locator('label:has-text("Approval / licence") select');
      await approvalSelect2.selectOption({ label: APPROVAL_NAME });
      await waitForText(page, 'Approval-specific details');
      await page.locator('label:has-text("Application purpose") select').selectOption({ label: 'New approval / registration' });
      await page.locator('label:has-text("Business activity / scope notes") textarea').fill('E2E retail shop application with detailed operational scope notes.');
      await page.locator('label:has-text("Outlet type") select').selectOption({ index: 1 });
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Applicant information');
      await page.locator('label:has-text("Full name") input').fill(OWNER_NAME);
      await page.locator('label:has-text("Designation / role") input').fill('Owner');
      await page.locator('label:has-text("Email address") input').fill(OWNER_EMAIL);
      await page.locator('label:has-text("Phone number") input').fill('+91 9876543210');
      await page.locator('label:has-text("ID document type") select').selectOption({ label: 'PAN (demo)' });
      await page.locator('label:has-text("ID number") input').fill('ABCDE1234F');
      await page.locator('label:has-text("Correspondence address") textarea').fill('101 E2E Street, Pune, Maharashtra 411001');
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Required documents');
      const requiredInputs = page.locator('.new-app-doc-card:has(.new-app-required-pill) input[type="file"]');
      const requiredCount = await requiredInputs.count();
      assert.ok(requiredCount > 0, 'Expected required document upload inputs');
      for (let index = 0; index < requiredCount; index += 1) {
        await requiredInputs.nth(index).setInputFiles({
          name: `e2e-document-${index + 1}.pdf`,
          mimeType: 'application/pdf',
          buffer: PDF_BUFFER,
        });
      }
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Review & submit');
      await page.locator('.new-app-declaration input[type="checkbox"]').check();
      await page.getByRole('button', { name: /Submit application/i }).click();
      await waitForText(page, 'Application submitted successfully');
      applicationNumber = (await page.locator('.new-app-confirm-ref').innerText()).trim();
      assert.match(applicationNumber, /^BF-/);
    });

    await step('business sees the submitted application in My Applications', async () => {
      await page.getByRole('link', { name: /Go to My Applications/i }).click();
      await page.waitForURL(/\/business\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Submitted'));
    });

    await step('admin creates an officer account through Manage Users', async () => {
      await logout(page, '.business-logout');
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.reload();
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      assert.match(page.url(), /\/admin$/);
      await page.goto(`${BASE_URL}/business`);
      await page.waitForURL(/\/admin$/);
      await page.goto(`${BASE_URL}/officer`);
      await page.waitForURL(/\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.getByRole('link', { name: 'Manage Users' }).click();
      await page.waitForURL(/\/admin\/users$/);
      await waitForText(page, 'Manage users');
      const userStatusFilter = page.locator('.admin-toolbar label:has-text("Status") select');
      await userStatusFilter.selectOption('active');
      await page.getByRole('button', { name: /Add user/i }).click();
      const dialog = page.getByRole('dialog', { name: 'Add user' });
      await dialog.getByLabel('Full name').fill(OFFICER_NAME);
      await dialog.getByLabel('Email address').fill(OFFICER_EMAIL);
      await dialog.locator('label:has-text("Role") select').selectOption('officer');
      await dialog.locator('label:has-text("Department") select').selectOption({ label: DEPARTMENT_NAME });
      await dialog.getByLabel('Temporary password').fill(OFFICER_PASSWORD);

      let gate;
      try {
        gate = await createRequestGate(page, 'GET', '/api/admin/users');
        const createPromise = waitForApiResponse(page, 'POST', '/api/admin/users');
        await dialog.getByRole('button', { name: /Create account/i }).click();
        await createPromise;
        await gate.blocked;
        assert.equal(await dialog.isVisible(), true, 'Add user dialog should remain mounted while the refresh runs');
        assert.equal(await dialog.getByLabel('Email address').inputValue(), OFFICER_EMAIL, 'Add user form values should be preserved during refresh');
        await page.locator('.admin-refresh-status').waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Loading admin workspace…').count(), 0, 'Admin workspace should not reset to the full-page loader during refresh');
        const refreshPromise = waitForApiResponse(page, 'GET', '/api/admin/users');
        gate.release();
        await refreshPromise;
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('tr', { hasText: OFFICER_EMAIL }).waitFor();
        assert.equal(await userStatusFilter.inputValue(), 'active', 'Selected user filter should be preserved during refresh');
        await page.locator('.admin-success').filter({ hasText: 'User account created' }).waitFor();
      } finally {
        await gate?.unroute();
      }

      // Create a second officer dedicated to the department-dependency fixture so the
      // reviewing officer stays in the Municipal department.
      const departmentsResponse = await page.request.get(`${BASE_URL}/api/admin/departments`);
      assert.equal(departmentsResponse.status(), 200);
      const departmentList = (await departmentsResponse.json()).departments || [];
      const municipalDepartment = departmentList.find((department) => department.name === DEPARTMENT_NAME);
      assert.ok(municipalDepartment, `Expected department ${DEPARTMENT_NAME}`);
      const deptOfficerResponse = await page.request.post(`${BASE_URL}/api/admin/users`, {
        data: {
          name: DEPT_OFFICER_NAME,
          email: DEPT_OFFICER_EMAIL,
          password: DEPT_OFFICER_PASSWORD,
          role: 'officer',
          department: municipalDepartment.id,
        },
      });
      assert.equal(deptOfficerResponse.status(), 201, 'Expected the department fixture officer to be created');
    });

    await step('admin sees department dependencies and deletion is only enabled for unused departments', async () => {
      const protectedDeptName = `E2E Protected Department ${RUN_ID}`;
      const unusedDeptName = `E2E Unused Department ${RUN_ID}`;
      const blockedMessage = 'This department cannot be deleted while it is linked to approvals, applications, officers, or workflows.';

      await page.getByRole('link', { name: 'Manage Departments' }).click();
      await page.waitForURL(/\/admin\/departments$/);
      await waitForText(page, 'Manage departments');

      const createDepartment = async (name, assignOfficer) => {
        await page.getByRole('button', { name: /Add department/i }).click();
        const dialog = page.getByRole('dialog', { name: 'Add department' });
        await dialog.waitFor();
        await dialog.getByLabel('Department name').fill(name);
        await dialog.getByLabel('Description').fill(`E2E dependency check ${RUN_ID}`);
        if (assignOfficer) {
          const officerSelect = dialog.locator('label:has-text("Assign officers") select');
          const officerValue = await officerSelect.locator('option').evaluateAll(
            (options, search) => options.find((option) => option.textContent.includes(search))?.value,
            DEPT_OFFICER_NAME,
          );
          assert.ok(officerValue, `Expected an officer option for ${DEPT_OFFICER_NAME}`);
          await officerSelect.selectOption(officerValue);
        }
        const createPromise = waitForApiResponse(page, 'POST', '/api/admin/departments');
        await dialog.getByRole('button', { name: /Add department/i }).click();
        await createPromise;
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('tr', { hasText: name }).waitFor();
      };

      await createDepartment(protectedDeptName, true);
      const protectedRow = page.locator('tr', { hasText: protectedDeptName }).first();
      await protectedRow.getByText('Approvals: 0').waitFor();
      await protectedRow.getByText('Applications: 0').waitFor();
      await protectedRow.getByText('Officers: 1').waitFor();
      await protectedRow.getByText('Workflows: 0').waitFor();
      const protectedDelete = protectedRow.getByRole('button', { name: `Delete ${protectedDeptName}` });
      assert.equal(await protectedDelete.isDisabled(), true, 'Delete should be disabled for a department with dependencies');
      assert.equal(await protectedDelete.getAttribute('title'), blockedMessage);

      await createDepartment(unusedDeptName, false);
      const unusedRow = page.locator('tr', { hasText: unusedDeptName }).first();
      await unusedRow.getByText('Approvals: 0').waitFor();
      await unusedRow.getByText('Applications: 0').waitFor();
      await unusedRow.getByText('Officers: 0').waitFor();
      await unusedRow.getByText('Workflows: 0').waitFor();
      const unusedDelete = unusedRow.getByRole('button', { name: `Delete ${unusedDeptName}` });
      assert.equal(await unusedDelete.isDisabled(), false, 'Delete should be enabled for an unused department');

      let confirmMessage = '';
      page.once('dialog', async (dialog) => {
        confirmMessage = dialog.message();
        await dialog.accept();
      });
      const deletePromise = waitForApiResponse(page, 'DELETE', (requestPath) => /^\/api\/admin\/departments\/[^/]+$/.test(requestPath));
      const refreshPromise = waitForApiResponse(page, 'GET', '/api/admin/departments');
      await unusedDelete.click();
      await deletePromise;
      await refreshPromise;
      assert.match(confirmMessage, /Delete the department/i);
      await page.locator('tr', { hasText: unusedDeptName }).waitFor({ state: 'detached' });
    });

    await step('admin adds a category without unmounting the category manager', async () => {
      await page.getByRole('link', { name: 'Approval Catalogue' }).click();
      await page.waitForURL(/\/admin\/approvals$/);
      await page.getByRole('heading', { level: 2, name: 'Approval catalogue' }).waitFor();
      const approvalStatusFilter = page.locator('.admin-toolbar label:has-text("Status") select');
      await approvalStatusFilter.selectOption('potential');
      await page.getByRole('button', { name: 'Manage categories' }).click();
      const dialog = page.getByRole('dialog', { name: 'Manage business categories' });
      await dialog.waitFor();
      await dialog.getByLabel('New category').fill(CATEGORY_NAME);

      let gate;
      try {
        gate = await createRequestGate(page, 'GET', '/api/admin/categories');
        const addPromise = waitForApiResponse(page, 'POST', '/api/admin/categories');
        await dialog.getByRole('button', { name: 'Add category' }).click();
        await addPromise;
        await gate.blocked;
        assert.equal(await dialog.isVisible(), true, 'Category manager should remain mounted while the refresh runs');
        assert.equal(await dialog.getByLabel('New category').inputValue(), CATEGORY_NAME, 'Category form values should be preserved during refresh');
        await page.locator('.admin-refresh-status').waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Loading admin workspace…').count(), 0, 'Admin workspace should not reset during category refresh');
        const refreshPromise = waitForApiResponse(page, 'GET', '/api/admin/categories');
        gate.release();
        await refreshPromise;
        await dialog.locator('.admin-category-list li', { hasText: CATEGORY_NAME }).waitFor();
        assert.equal(await dialog.isVisible(), true, 'Category manager should stay open after the refresh completes');
        assert.equal(await dialog.getByLabel('New category').inputValue(), '');
        assert.equal(await approvalStatusFilter.inputValue(), 'potential', 'Selected approval filter should be preserved during category refresh');
        await dialog.getByRole('button', { name: 'Done' }).click();
        await dialog.waitFor({ state: 'hidden' });
        await approvalStatusFilter.selectOption('all');
      } finally {
        await gate?.unroute();
      }
    });

    await step('admin adds an approval entry without unmounting the catalogue form', async () => {
      const approvalStatusFilter = page.locator('.admin-toolbar label:has-text("Status") select');
      await approvalStatusFilter.selectOption('potential');
      await page.getByRole('button', { name: /Add approval/i }).click();
      const dialog = page.getByRole('dialog', { name: 'Add approval entry' });
      await dialog.waitFor();
      const nameInput = dialog.locator('label:has-text("Approval type/name") input');
      await nameInput.fill(APPROVAL_ENTRY_NAME);
      await dialog.locator('label:has-text("Department") select').selectOption({ label: DEPARTMENT_NAME });
      await dialog.locator('.admin-checkbox-group input[type="checkbox"]').first().check();
      await dialog.locator('label:has-text("Required documents") textarea').fill('E2E required document');

      let gate;
      try {
        gate = await createRequestGate(page, 'GET', '/api/admin/approvals');
        const addPromise = waitForApiResponse(page, 'POST', '/api/admin/approvals');
        await dialog.getByRole('button', { name: 'Add entry' }).click();
        await addPromise;
        await gate.blocked;
        assert.equal(await dialog.isVisible(), true, 'Approval form should remain mounted while the refresh runs');
        assert.equal(await nameInput.inputValue(), APPROVAL_ENTRY_NAME, 'Approval form values should be preserved during refresh');
        await page.locator('.admin-refresh-status').waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Loading admin workspace…').count(), 0, 'Admin workspace should not reset during approval refresh');
        const refreshPromise = waitForApiResponse(page, 'GET', '/api/admin/approvals');
        gate.release();
        await refreshPromise;
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('tr', { hasText: APPROVAL_ENTRY_NAME }).waitFor();
        assert.equal(await approvalStatusFilter.inputValue(), 'potential', 'Selected approval filter should be preserved during approval refresh');
        await page.locator('.admin-success').filter({ hasText: 'Approval catalogue entry created.' }).waitFor();
      } finally {
        await gate?.unroute();
      }
    });

    await step('admin views the submitted application and assigns the officer', async () => {
      await page.getByRole('link', { name: 'All Applications', exact: true }).first().click();
      await page.waitForURL(/\/admin\/applications$/);
      await waitForText(page, 'All applications');
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Submitted'));
      await row.getByRole('link', { name: `View application ${applicationNumber}` }).click();
      await page.waitForURL(/\/admin\/applications\//);
      await waitForText(page, applicationNumber);

      const assignSelect = page.locator('label:has-text("Assign to officer") select');
      await chooseOptionContaining(assignSelect, OFFICER_NAME);
      const assignPromise = waitForApiResponse(page, 'PATCH', (requestPath) => /^\/api\/admin\/applications\/[^/]+\/assign$/.test(requestPath));
      await page.getByRole('button', { name: /Assign application/i }).click();
      await assignPromise;
      await page.locator('.admin-application-fields dd', { hasText: OFFICER_NAME }).first().waitFor();
    });

    await step('assigned officer reviews the application, verifies a document and requests corrections', async () => {
      await logout(page, '.admin-logout');
      await login(page, OFFICER_EMAIL, OFFICER_PASSWORD, /\/officer$/);
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();
      await page.reload();
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();
      assert.match(page.url(), /\/officer$/);
      await page.goto(`${BASE_URL}/business`);
      await page.waitForURL(/\/officer$/);
      await page.goto(`${BASE_URL}/admin`);
      await page.waitForURL(/\/officer$/);
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();

      await page.getByRole('link', { name: 'Assigned Applications' }).click();
      await page.waitForURL(/\/officer\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      await row.getByRole('link', { name: `Review ${applicationNumber}` }).click();
      await page.waitForURL(/\/officer\/applications\/.+\/review$/);
      await waitForText(page, applicationNumber);

      const firstDocument = page.locator('.officer-document-card').first();
      const previewResponsePromise = page.waitForResponse((response) => (
        response.request().method() === 'GET'
        && /\/api\/documents\/[^/]+\/download$/.test(new URL(response.url()).pathname)
      ), { timeout: 20000 });
      await firstDocument.getByRole('button', { name: 'Preview' }).click();
      const previewResponse = await previewResponsePromise;
      assert.equal(previewResponse.status(), 200, 'Officer preview should stream the document from the secure download endpoint');
      assert.match(previewResponse.headers()['content-type'] || '', /application\/pdf/);
      await page.locator('.officer-preview-dialog .officer-pdf-preview').waitFor({ state: 'visible' });
      assert.equal(
        await page.getByText('This record stores file metadata only').count(),
        0,
        'Officer preview must not show the metadata-only placeholder for stored documents',
      );
      await page.locator('.officer-preview-dialog').getByRole('button', { name: 'Close dialog' }).click();
      await page.locator('.officer-preview-dialog').waitFor({ state: 'detached' });

      await firstDocument.getByRole('button', { name: 'Verified' }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'marked verified' }).waitFor();

      await page.locator('#officer-internal-note').fill(PRIVATE_NOTE);
      await page.getByRole('button', { name: /Save internal note/i }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'Private officer note saved' }).waitFor();

      await page.getByRole('button', { name: /Request Corrections/i }).click();
      const confirmForm = page.locator('.officer-confirm-form');
      await confirmForm.locator('textarea').nth(0).fill(CORRECTION_REASON);
      await confirmForm.locator('textarea').nth(1).fill('Internal follow-up for the correction.');
      await confirmForm.getByRole('button', { name: /Confirm Request Corrections/i }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'Correction Required saved.' }).waitFor();
      await page.locator('.officer-review-hero-meta .officer-status-badge', { hasText: 'Correction Required' }).waitFor();
    });

    await step('business owner sees the correction, uploads a corrected copy and resubmits', async () => {
      await logout(page, '.officer-logout');
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();

      await page.getByRole('link', { name: 'My Applications' }).click();
      await page.waitForURL(/\/business\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Correction Required'));
      await row.getByRole('link', { name: /View details/i }).click();
      await page.waitForURL(/\/business\/applications\//);
      await waitForText(page, applicationNumber);
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Correction Required' }).waitFor();
      await waitForText(page, CORRECTION_REASON);

      // Private officer notes must never reach the business owner's view.
      assert.equal((await page.content()).includes(PRIVATE_NOTE), false, 'Private officer note leaked to business view');

      const replaceInput = page.locator('label:has-text("Upload corrected copy") input[type="file"]').first();
      await replaceInput.setInputFiles({
        name: `corrected-document-${RUN_ID}.png`,
        mimeType: 'image/png',
        buffer: PNG_BUFFER,
      });
      await waitForText(page, 'Corrected document uploaded. You can now resubmit the application.');
      await page.getByRole('button', { name: /Resubmit application/i }).click();
      await waitForText(page, 'Application resubmitted for officer review.');
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Submitted' }).waitFor();

      await page.reload();
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Submitted' }).waitFor();
      await waitForText(page, applicationNumber);
    });

    await step('officer approves the resubmitted application', async () => {
      await logout(page, '.business-logout');
      await login(page, OFFICER_EMAIL, OFFICER_PASSWORD, /\/officer$/);
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();
      await page.getByRole('link', { name: 'Assigned Applications' }).click();
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      await row.getByRole('link', { name: `Review ${applicationNumber}` }).click();
      await page.waitForURL(/\/officer\/applications\/.+\/review$/);
      await waitForText(page, applicationNumber);

      await page.getByRole('button', { name: /Approve Application/i }).click();
      const confirmForm = page.locator('.officer-confirm-form');
      await confirmForm.locator('textarea').nth(0).fill(OFFICER_REMARK);
      await confirmForm.getByRole('button', { name: /Confirm Approve Application/i }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'Approved saved.' }).waitFor();
      await page.locator('.officer-review-hero-meta .officer-status-badge', { hasText: 'Approved' }).waitFor();
    });

    await step('admin confirms the same application is approved and audit logs reflect the workflow', async () => {
      await logout(page, '.officer-logout');
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();

      await waitForText(page, applicationNumber);
      await page.getByRole('link', { name: 'All Applications', exact: true }).first().click();
      await page.waitForURL(/\/admin\/applications$/);
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Approved'));
      await row.getByRole('link', { name: `View application ${applicationNumber}` }).click();
      await page.waitForURL(/\/admin\/applications\//);
      await waitForText(page, applicationNumber);
      await page.locator('.admin-status', { hasText: 'Approved' }).first().waitFor();

      const notesSection = page.locator('section.admin-application-notes');
      await notesSection.waitFor();
      await notesSection.getByRole('heading', { name: 'Internal Officer Notes' }).waitFor();
      await notesSection.getByText('ADMIN READ-ONLY ACCESS').waitFor();
      await notesSection.getByText(PRIVATE_NOTE).waitFor();
      await notesSection.getByText(OFFICER_NAME).first().waitFor();
      await notesSection.getByText(DEPARTMENT_NAME).first().waitFor();
      assert.equal(
        await notesSection.locator('textarea, input, button').count(),
        0,
        'Admin internal officer notes section must not expose create, edit, delete or save controls',
      );

      const assignmentPanel = page.locator('section.admin-panel').filter({ has: page.getByRole('heading', { name: 'Assignment', exact: true }) });
      await assignmentPanel.getByText('This application is finalised and cannot be reassigned.').waitFor();
      assert.equal(
        await assignmentPanel.getByRole('button', { name: /Assign application/i }).count(),
        0,
        'Finalised applications must not expose an assignment submit button',
      );

      const documentsPanel = page.locator('section.admin-panel').filter({ has: page.getByRole('heading', { name: 'Submitted documents' }) });
      const previewButton = documentsPanel.locator('button[aria-label^="Preview "]').first();
      await previewButton.waitFor();
      await previewButton.click();
      const docPreviewDialog = page.getByRole('dialog', { name: /^Document preview:/ });
      await docPreviewDialog.waitFor();
      await docPreviewDialog.locator('iframe, img').first().waitFor({ timeout: 20000 });
      await page.keyboard.press('Escape');
      await docPreviewDialog.waitFor({ state: 'detached' });

      await page.getByRole('link', { name: 'Audit Logs' }).click();
      await page.waitForURL(/\/admin\/audit-logs$/);
      await waitForText(page, 'Application submitted');
      await waitForText(page, 'Application assigned');
      await waitForText(page, 'Application approved');
      await waitForText(page, 'Internal notes viewed');
      assert.equal(
        (await page.content()).includes(PRIVATE_NOTE),
        false,
        'Internal note content must not appear in general activity or audit logs',
      );
    });

    await step('admin tables stay contained and expose status and action columns at 1024, 1280 and 1440px', async () => {
      const adminTables = [
        ['/admin/applications', 'All applications'],
        ['/admin/approvals', 'Approval catalogue'],
      ];
      for (const width of [1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const [path, heading] of adminTables) {
          await page.goto(`${BASE_URL}${path}`);
          await page.getByRole('heading', { level: 2, name: heading }).waitFor();
          await page.locator('.admin-table tbody tr').first().waitFor();
          const layout = await page.evaluate(async () => {
            const doc = document.documentElement;
            const wrap = document.querySelector('.admin-table-wrap');
            const headers = [...document.querySelectorAll('.admin-table thead th')];
            const statusIndex = headers.findIndex((th) => /Status/i.test(th.textContent));
            const actionIndex = headers.length - 1;
            const row = document.querySelector('.admin-table tbody tr');
            wrap.scrollLeft = wrap.scrollWidth;
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const wrapRect = wrap.getBoundingClientRect();
            const statusRect = row.cells[statusIndex].getBoundingClientRect();
            const actionRect = row.cells[actionIndex].getBoundingClientRect();
            return {
              docScrollWidth: doc.scrollWidth,
              docClientWidth: doc.clientWidth,
              overflowX: getComputedStyle(wrap).overflowX,
              wrapLeft: wrapRect.left,
              wrapRight: wrapRect.right,
              statusRect: { left: statusRect.left, right: statusRect.right },
              actionRect: { left: actionRect.left, right: actionRect.right },
              hasStatusColumn: Boolean(row.cells[statusIndex]),
              hasActionColumn: Boolean(row.cells[actionIndex]),
            };
          });
          assert.ok(layout.hasStatusColumn && layout.hasActionColumn, `${path} should render status and action columns at ${width}px`);
          assert.ok(layout.docScrollWidth <= layout.docClientWidth + 1, `${path} overflows the document at ${width}px: ${layout.docScrollWidth} > ${layout.docClientWidth}`);
          assert.equal(layout.overflowX, 'auto', `${path} table wrapper should provide contained horizontal scrolling at ${width}px`);
          assert.ok(layout.statusRect.left >= layout.wrapLeft - 1 && layout.statusRect.right <= layout.wrapRight + 1, `${path} status column should be reachable at ${width}px`);
          assert.ok(layout.actionRect.left >= layout.wrapLeft - 1 && layout.actionRect.right <= layout.wrapRight + 1, `${path} action column should be reachable at ${width}px`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    });

    await step('business notifications and timeline reflect the approved state', async () => {
      await logout(page, '.admin-logout');
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();

      await page.getByRole('link', { name: 'Notifications' }).click();
      await page.waitForURL(/\/business\/notifications$/);
      await waitForText(page, 'Application approved');
      await waitForText(page, 'Correction requested');

      await page.getByRole('link', { name: 'My Applications' }).click();
      const row = page.locator('tr', { hasText: applicationNumber }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes('Approved'));
      await row.getByRole('link', { name: /View details/i }).click();
      await page.waitForURL(/\/business\/applications\//);
      await page.locator('.app-detail-status-block .apps-status', { hasText: 'Approved' }).waitFor();
      await waitForText(page, 'Application submitted');
      await waitForText(page, 'Approved');
      assert.equal((await page.content()).includes(PRIVATE_NOTE), false, 'Private officer note leaked after approval');
    });

    await step('business owner starts and submits a renewal application', async () => {
      await page.locator('aside[aria-label="Business owner navigation"]').getByRole('link', { name: 'Compliance & Renewals' }).click();
      await page.waitForURL(/\/business\/compliance$/);
      await page.locator('#compliance-title').waitFor();
      const complianceRow = page.locator('.compliance-table tbody tr', { hasText: BUSINESS_NAME }).filter({ hasText: APPROVAL_NAME }).first();
      await complianceRow.waitFor();
      const beforeExpiry = (await complianceRow.locator('td').nth(4).locator('strong').innerText()).trim();
      assert.ok(beforeExpiry && !beforeExpiry.includes('Date unavailable'));

      await complianceRow.locator('.compliance-view-button').click();
      const detailsDialog = page.getByRole('dialog', { name: 'Compliance record details' });
      await detailsDialog.waitFor();
      await detailsDialog.locator('.compliance-details-heading h3', { hasText: APPROVAL_NAME }).waitFor();
      await detailsDialog.getByRole('button', { name: 'Close', exact: true }).click();
      await detailsDialog.waitFor({ state: 'detached' });

      await complianceRow.locator('.compliance-renew-button').click();
      await page.waitForURL(/\/business\/applications\/new\?/);
      await waitForText(page, 'New application');

      await chooseOptionContaining(page.locator('label:has-text("Registered business") select'), BUSINESS_NAME);
      await page.locator('label:has-text("Approval / licence") select').selectOption({ label: APPROVAL_NAME });
      await waitForText(page, 'Approval-specific details');
      const purposeValue = await page.locator('label:has-text("Application purpose") select').inputValue();
      assert.match(purposeValue, /Renewal/i);
      await page.locator('label:has-text("Business activity / scope notes") textarea').fill('E2E renewal application for the approved trade permission.');
      await page.locator('label:has-text("Outlet type") select').selectOption({ index: 1 });
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Applicant information');
      await page.locator('label:has-text("Full name") input').fill(OWNER_NAME);
      await page.locator('label:has-text("Designation / role") input').fill('Owner');
      await page.locator('label:has-text("Email address") input').fill(OWNER_EMAIL);
      await page.locator('label:has-text("Phone number") input').fill('+91 9876543210');
      await page.locator('label:has-text("ID document type") select').selectOption({ label: 'PAN (demo)' });
      await page.locator('label:has-text("ID number") input').fill('ABCDE1234F');
      await page.locator('label:has-text("Correspondence address") textarea').fill('101 E2E Street, Pune, Maharashtra 411001');
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Required documents');
      const renewalRequiredInputs = page.locator('.new-app-doc-card:has(.new-app-required-pill) input[type="file"]');
      const renewalRequiredCount = await renewalRequiredInputs.count();
      assert.ok(renewalRequiredCount > 0, 'Expected required document upload inputs for the renewal');
      for (let index = 0; index < renewalRequiredCount; index += 1) {
        await renewalRequiredInputs.nth(index).setInputFiles({
          name: `e2e-renewal-document-${index + 1}.pdf`,
          mimeType: 'application/pdf',
          buffer: PDF_BUFFER,
        });
      }
      await page.getByRole('button', { name: /^Continue$/ }).click();

      await waitForText(page, 'Review & submit');
      await page.locator('.new-app-declaration input[type="checkbox"]').check();
      await page.getByRole('button', { name: /Submit application/i }).click();
      await waitForText(page, 'Application submitted successfully');
      renewalNumber = (await page.locator('.new-app-confirm-ref').innerText()).trim();
      assert.match(renewalNumber, /^BF-/);
      assert.notEqual(renewalNumber, applicationNumber);
      e2eState.renewalBeforeExpiry = beforeExpiry;
    });

    await step('admin assigns the renewal application to the officer', async () => {
      await logout(page, '.business-logout');
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.getByRole('link', { name: 'All Applications', exact: true }).first().click();
      await page.waitForURL(/\/admin\/applications$/);
      const row = page.locator('tr', { hasText: renewalNumber }).first();
      await row.waitFor();
      await row.getByRole('link', { name: `View application ${renewalNumber}` }).click();
      await page.waitForURL(/\/admin\/applications\//);
      await waitForText(page, renewalNumber);
      const assignSelect = page.locator('label:has-text("Assign to officer") select');
      await chooseOptionContaining(assignSelect, OFFICER_NAME);
      const assignPromise = waitForApiResponse(page, 'PATCH', (requestPath) => /^\/api\/admin\/applications\/[^/]+\/assign$/.test(requestPath));
      await page.getByRole('button', { name: /Assign application/i }).click();
      await assignPromise;
      await page.locator('.admin-application-fields dd', { hasText: OFFICER_NAME }).first().waitFor();
    });

    await step('officer approves the renewal and the compliance expiry extends once with history', async () => {
      await logout(page, '.admin-logout');
      await login(page, OFFICER_EMAIL, OFFICER_PASSWORD, /\/officer$/);
      await page.locator('aside[aria-label="Officer navigation"]').waitFor();
      await page.getByRole('link', { name: 'Assigned Applications' }).click();
      await page.waitForURL(/\/officer\/applications$/);
      const row = page.locator('tr', { hasText: renewalNumber }).first();
      await row.waitFor();
      await row.getByRole('link', { name: `Review ${renewalNumber}` }).click();
      await page.waitForURL(/\/officer\/applications\/.+\/review$/);
      await waitForText(page, renewalNumber);

      await page.getByRole('button', { name: /Approve Application/i }).click();
      const confirmForm = page.locator('.officer-confirm-form');
      await confirmForm.locator('textarea').nth(0).fill('Renewal verified and approved.');
      await confirmForm.getByRole('button', { name: /Confirm Approve Application/i }).click();
      await page.locator('.officer-success-notice').filter({ hasText: 'Approved saved.' }).waitFor();
      await page.locator('.officer-review-hero-meta .officer-status-badge', { hasText: 'Approved' }).waitFor();

      await logout(page, '.officer-logout');
      await login(page, OWNER_EMAIL, OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.getByRole('link', { name: 'Compliance & Renewals' }).click();
      await page.waitForURL(/\/business\/compliance$/);
      await page.locator('#compliance-title').waitFor();

      const matchingRecords = page.locator('.compliance-table tbody tr', { hasText: BUSINESS_NAME }).filter({ hasText: APPROVAL_NAME });
      assert.equal(await matchingRecords.count(), 1, 'Renewal approval must not create a duplicate compliance record');
      const recordRow = matchingRecords.first();
      await recordRow.waitFor();
      const afterExpiry = (await recordRow.locator('td').nth(4).locator('strong').innerText()).trim();
      assert.notEqual(afterExpiry, e2eState.renewalBeforeExpiry, 'Renewal approval should extend the expiry date');

      await recordRow.locator('.compliance-view-button').click();
      const detailsDialog = page.getByRole('dialog', { name: 'Compliance record details' });
      await detailsDialog.waitFor();
      const historyText = await detailsDialog.locator('.compliance-history').innerText();
      assert.match(historyText, /Renewal approved/i);
      assert.ok(historyText.includes(renewalNumber), 'Renewal history should reference the renewal application number');
      await detailsDialog.getByRole('button', { name: 'Close', exact: true }).click();
      await detailsDialog.waitFor({ state: 'detached' });
    });

    await step('business document preview streams securely and revokes its blob URL on close', async () => {
      await page.locator('aside[aria-label="Business owner navigation"]').getByRole('link', { name: 'Documents', exact: true }).click();
      await page.waitForURL(/\/business\/documents$/);
      const pdfRow = page.locator('.doc-table tbody tr').filter({ hasText: 'PDF' }).first();
      await pdfRow.waitFor();
      await pdfRow.locator('.doc-action-btn').first().click();
      const detailsDialog = page.getByRole('dialog', { name: 'Document details' });
      await detailsDialog.waitFor();

      const previewResponsePromise = page.waitForResponse((response) => (
        response.request().method() === 'GET'
        && /\/api\/documents\/[^/]+\/download$/.test(new URL(response.url()).pathname)
      ), { timeout: 20000 });
      await detailsDialog.getByRole('button', { name: 'Preview current' }).click();
      const previewResponse = await previewResponsePromise;
      assert.equal(previewResponse.status(), 200, 'Business owner preview should use the authenticated download endpoint');
      assert.match(previewResponse.headers()['content-type'] || '', /application\/pdf/);
      documentDownloadUrl = previewResponse.url();

      const previewDialog = page.getByRole('dialog', { name: 'Document preview' });
      await previewDialog.waitFor();
      const previewFrame = previewDialog.locator('iframe.doc-preview-frame');
      await previewFrame.waitFor({ state: 'visible' });
      const blobUrl = await previewFrame.getAttribute('src');
      assert.ok(blobUrl?.startsWith('blob:'), 'PDF preview should use a blob URL for the authorized stream');

      const blobWorksWhileOpen = await page.evaluate(async (url) => {
        try {
          const response = await fetch(url);
          return response.ok;
        } catch {
          return false;
        }
      }, blobUrl);
      assert.equal(blobWorksWhileOpen, true, 'Preview blob URL should resolve while the preview modal is open');

      await previewDialog.getByRole('button', { name: 'Close dialog' }).click();
      await previewDialog.waitFor({ state: 'detached' });
      expectedBlobErrorUrls.add(blobUrl);
      const blobWorksAfterClose = await page.evaluate(async (url) => {
        try {
          const response = await fetch(url);
          return response.ok;
        } catch {
          return false;
        }
      }, blobUrl);
      assert.equal(blobWorksAfterClose, false, 'Preview blob URL must be revoked after the preview closes');

      await detailsDialog.getByRole('button', { name: 'Close dialog' }).click();
      await detailsDialog.waitFor({ state: 'detached' });
    });

    await step('logout clears the session and protected routes redirect to login', async () => {
      await logout(page, '.business-logout');
      await page.goto(`${BASE_URL}/business`);
      await page.waitForURL(/\/login$/, { timeout: 20000 });
    });

    await step('different Business Owner sees no documents and cannot use a copied document URL', async () => {
      assert.ok(documentDownloadUrl, 'Expected a captured protected document URL');
      await page.goto(`${BASE_URL}/register`);
      await page.locator('#register-name').fill(OTHER_OWNER_NAME);
      await page.locator('#register-email').fill(OTHER_OWNER_EMAIL);
      await page.locator('#register-phone').fill('+91 9000000099');
      await page.locator('#register-password').fill(OTHER_OWNER_PASSWORD);
      await page.locator('#register-confirm-password').fill(OTHER_OWNER_PASSWORD);
      await page.locator('input[name="acceptTerms"]').check();
      await page.getByRole('button', { name: /Create Account/i }).click();
      await page.waitForURL(/\/login$/);
      await waitForText(page, 'Registration successful! Please log in.');
      await login(page, OTHER_OWNER_EMAIL, OTHER_OWNER_PASSWORD, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();

      await page.locator('aside[aria-label="Business owner navigation"]').getByRole('link', { name: 'Documents', exact: true }).click();
      await page.waitForURL(/\/business\/documents$/);
      await waitForText(page, 'No documents yet');

      const directDownload = await page.request.get(documentDownloadUrl);
      assert.ok([403, 404].includes(directDownload.status()), `Expected denied direct document download, got ${directDownload.status()}`);
      assert.match(directDownload.headers()['content-type'] || '', /application\/json/);
      assert.ok(!(await directDownload.text()).includes('%PDF-'), 'Denied direct document response must not contain PDF bytes');

      const metadataUrl = documentDownloadUrl.replace(/\/download$/, '');
      const directMetadata = await page.request.get(metadataUrl);
      assert.ok([403, 404].includes(directMetadata.status()), `Expected denied document metadata request, got ${directMetadata.status()}`);
      assert.match(directMetadata.headers()['content-type'] || '', /application\/json/);
      assert.ok(!(await directMetadata.text()).includes('%PDF-'));

      await logout(page, '.business-logout');
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log(`\nE2E PASSED for application ${applicationNumber}`);
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('E2E FAILED:', error.message);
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
