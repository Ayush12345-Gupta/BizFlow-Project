import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { trackConsoleIssues } from './consoleGuard.mjs';

const BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const RUN_ID = Date.now().toString(36);

const BUSINESS = {
  name: `Role Business ${RUN_ID}`,
  email: `bizflow.roles.business.${RUN_ID}@gmail.com`,
  phone: '+91 9000000012',
  password: 'b',
};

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
  await page.locator(selector).click();
  await page.waitForURL(/\/login$/, { timeout: 20000 });
}

async function registerBusinessOwner(page, { name, email, phone, password }) {
  await page.goto(`${BASE_URL}/register`);
  await page.locator('#register-name').fill(name);
  await page.locator('#register-email').fill(email);
  await page.locator('#register-phone').fill(phone);
  await page.locator('#register-password').fill(password);
  await page.locator('#register-confirm-password').fill(password);
  await page.locator('input[name="acceptTerms"]').check();
  await page.getByRole('button', { name: /Create Account/i }).click();
}

async function run() {
  const executablePath = chromeCandidates.find((candidate) => fs.existsSync(candidate));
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
  trackConsoleIssues(page, consoleIssues);

  try {
    await step('public registration shows a fixed Business Owner role and no role dropdown', async () => {
      await page.goto(`${BASE_URL}/register`);
      const roleField = page.locator('#register-role');
      assert.equal(await roleField.inputValue(), 'Business Owner');
      assert.equal(await roleField.getAttribute('readonly'), '');
      assert.equal(await page.locator('select#register-role').count(), 0);
      assert.equal(await page.locator('#register-authorization-code').count(), 0);
    });

    await step('register a business owner, redirect to login and sign in manually', async () => {
      await registerBusinessOwner(page, BUSINESS);
      await page.waitForURL(/\/login$/, { timeout: 20000 });
      await waitForText(page, 'Registration successful! Please log in.');
      await login(page, BUSINESS.email, BUSINESS.password, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await page.reload();
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      assert.match(page.url(), /\/business$/);

      await page.goto(`${BASE_URL}/officer`);
      await page.waitForURL(/\/business$/);
      await page.goto(`${BASE_URL}/admin`);
      await page.waitForURL(/\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();

      await logout(page, '.business-logout');
      await login(page, BUSINESS.email, BUSINESS.password, /\/business$/);
      await page.locator('aside[aria-label="Business owner navigation"]').waitFor();
      await logout(page, '.business-logout');
    });

    await step('direct API attempts to register officer or admin are rejected', async () => {
      const officerAttempt = await page.request.post(`${BASE_URL}/api/auth/register`, {
        data: {
          name: `API Officer ${RUN_ID}`,
          email: `bizflow.roles.api.officer.${RUN_ID}@gmail.com`,
          password: 'o',
          role: 'officer',
        },
      });
      assert.equal(officerAttempt.status(), 403);

      const adminAttempt = await page.request.post(`${BASE_URL}/api/auth/register`, {
        data: {
          name: `API Admin ${RUN_ID}`,
          email: `bizflow.roles.api.admin.${RUN_ID}@gmail.com`,
          password: 'a',
          role: 'admin',
        },
      });
      assert.equal(adminAttempt.status(), 403);
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log('\nROLE REGISTRATION E2E PASSED');
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-role-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('ROLE REGISTRATION E2E FAILED:', error.message);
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
