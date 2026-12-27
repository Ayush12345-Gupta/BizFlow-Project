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
const DEPARTMENT_NAME = 'Municipal Corporation / Local Body (Demo)';
const WORKFLOW_NAME = `E2E Workflow ${RUN_ID}`;
const UPDATED_WORKFLOW_NAME = `E2E Workflow Updated ${RUN_ID}`;
const DUPLICATE_WORKFLOW_NAME = `E2E Duplicate Stage ${RUN_ID}`;
let responseWorkflowId = '';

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

async function chooseOptionContaining(selectLocator, text) {
  const value = await selectLocator.locator('option').evaluateAll(
    (options, search) => options.find((option) => option.textContent.includes(search))?.value,
    text,
  );
  assert.ok(value, `Expected an option containing "${text}"`);
  await selectLocator.selectOption(value);
}

async function waitForResponse(page, method, pathname) {
  return page.waitForResponse((response) => (
    response.request().method() === method && new URL(response.url()).pathname === pathname
  ), { timeout: 20000 });
}

function fillStage(stage, { name }) {
  return (async () => {
    await stage.locator('label:has-text("Stage name") input').fill(name);
    await chooseOptionContaining(stage.locator('label').filter({ hasText: /^Department/ }).locator('select'), DEPARTMENT_NAME);
  })();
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

    await step('admin creates a workflow with ordered stages and optional officer', async () => {
      await login(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin$/);
      await page.locator('aside[aria-label="Admin navigation"]').waitFor();
      await page.getByRole('link', { name: 'Workflow Management' }).click();
      await page.waitForURL(/\/admin\/workflows$/);
      await page.getByRole('heading', { level: 2, name: 'Workflow management' }).waitFor();

      await page.getByRole('button', { name: 'Create workflow' }).click();
      const dialog = page.getByRole('dialog', { name: 'Create workflow' });
      await dialog.waitFor();
      await dialog.locator('label:has-text("Workflow name") input').fill(WORKFLOW_NAME);
      await dialog.locator('label:has-text("Business category") select').selectOption({ label: 'All categories' });

      const stageOne = dialog.locator('fieldset.admin-stage-editor').nth(0);
      await fillStage(stageOne, { name: 'Initial review' });
      const officerSelect = stageOne.locator('label:has-text("Responsible officer") select');
      const officerValue = await officerSelect.locator('option').evaluateAll(
        (options) => options.find((option) => option.value)?.value,
      );
      if (officerValue) await officerSelect.selectOption(officerValue);

      await dialog.getByRole('button', { name: /Add stage/i }).click();
      const stageTwo = dialog.locator('fieldset.admin-stage-editor').nth(1);
      await fillStage(stageTwo, { name: 'Final review' });

      // Reorder with Move up/Move down and verify the form order updates.
      await stageTwo.getByRole('button', { name: 'Move stage 2 up' }).click();
      let stageNames = await dialog.locator('fieldset.admin-stage-editor label:has-text("Stage name") input').evaluateAll(
        (inputs) => inputs.map((input) => input.value),
      );
      assert.deepEqual(stageNames, ['Final review', 'Initial review']);
      await dialog.locator('fieldset.admin-stage-editor').nth(0).getByRole('button', { name: 'Move stage 1 down' }).click();
      stageNames = await dialog.locator('fieldset.admin-stage-editor label:has-text("Stage name") input').evaluateAll(
        (inputs) => inputs.map((input) => input.value),
      );
      assert.deepEqual(stageNames, ['Initial review', 'Final review']);

      const createResponse = waitForResponse(page, 'POST', '/api/admin/workflows');
      await dialog.getByRole('button', { name: 'Create workflow' }).click();
      const response = await createResponse;
      assert.equal(response.status(), 201);
      const responseBody = await response.json();
      responseWorkflowId = responseBody.workflow?.id || '';
      assert.ok(responseWorkflowId, 'Expected the created workflow id');
      await dialog.waitFor({ state: 'hidden' });

      const card = page.locator('.admin-workflow-card', { hasText: WORKFLOW_NAME }).first();
      await card.waitFor();
      const listedStages = await card.locator('.admin-stage-list li strong').evaluateAll(
        (elements) => elements.map((element) => element.textContent.trim()),
      );
      assert.deepEqual(listedStages, ['Initial review', 'Final review']);
    });

    await step('admin edits the workflow, adds a stage and saves', async () => {
      await page.getByRole('button', { name: `Edit ${WORKFLOW_NAME}` }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit workflow' });
      await dialog.waitFor();
      await dialog.locator('label:has-text("Workflow name") input').fill(UPDATED_WORKFLOW_NAME);
      await dialog.getByRole('button', { name: /Add stage/i }).click();
      const stageThree = dialog.locator('fieldset.admin-stage-editor').nth(2);
      await fillStage(stageThree, { name: 'Document check' });

      const updateResponse = waitForResponse(page, 'PUT', `/api/admin/workflows/${responseWorkflowId}`);
      await dialog.getByRole('button', { name: 'Save workflow' }).click();
      const response = await updateResponse;
      assert.equal(response.status(), 200);
      await dialog.waitFor({ state: 'hidden' });

      const card = page.locator('.admin-workflow-card', { hasText: UPDATED_WORKFLOW_NAME }).first();
      await card.waitFor();
      const listedStages = await card.locator('.admin-stage-list li strong').evaluateAll(
        (elements) => elements.map((element) => element.textContent.trim()),
      );
      assert.deepEqual(listedStages, ['Initial review', 'Final review', 'Document check']);
    });

    await step('duplicate stage names are rejected and Escape closes the modal', async () => {
      await page.getByRole('button', { name: 'Create workflow' }).click();
      const dialog = page.getByRole('dialog', { name: 'Create workflow' });
      await dialog.waitFor();
      await dialog.locator('label:has-text("Workflow name") input').fill(DUPLICATE_WORKFLOW_NAME);
      await fillStage(dialog.locator('fieldset.admin-stage-editor').nth(0), { name: 'Same stage' });
      await dialog.getByRole('button', { name: /Add stage/i }).click();
      await fillStage(dialog.locator('fieldset.admin-stage-editor').nth(1), { name: 'same stage' });

      const invalidResponse = waitForResponse(page, 'POST', '/api/admin/workflows');
      await dialog.getByRole('button', { name: 'Create workflow' }).click();
      const response = await invalidResponse;
      assert.equal(response.status(), 400);
      await dialog.locator('.admin-error').filter({ hasText: /Duplicate stage name/i }).waitFor();

      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    });

    await step('admin deletes the workflow', async () => {
      const card = page.locator('.admin-workflow-card', { hasText: UPDATED_WORKFLOW_NAME }).first();
      await card.waitFor();
      page.once('dialog', async (confirmDialog) => {
        assert.match(confirmDialog.message(), /Delete the workflow/i);
        await confirmDialog.accept();
      });
      const deleteResponse = waitForResponse(page, 'DELETE', `/api/admin/workflows/${responseWorkflowId}`);
      const refreshResponse = waitForResponse(page, 'GET', '/api/admin/workflows');
      await page.getByRole('button', { name: `Delete ${UPDATED_WORKFLOW_NAME}` }).click();
      assert.equal((await deleteResponse).status(), 200);
      assert.equal((await refreshResponse).status(), 200);
      await page.locator('.admin-workflow-card', { hasText: UPDATED_WORKFLOW_NAME }).waitFor({ state: 'detached' });
    });

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.map((error) => error.message).join('; ')}`);
    assert.deepEqual(consoleIssues, [], `Browser console errors/warnings: ${consoleIssues.join('; ')}`);
    console.log('\nWORKFLOW MANAGEMENT E2E PASSED');
  } catch (error) {
    const screenshotPath = path.resolve(process.cwd(), 'tests', 'e2e-workflow-failure.png');
    try {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.error(`\nScreenshot saved to ${screenshotPath}`);
    } catch (screenshotError) {
      console.error('Could not capture failure screenshot:', screenshotError.message);
    }
    console.error('WORKFLOW MANAGEMENT E2E FAILED:', error.message);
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
