/**
 * SRI SS GAS AGENCY V2.0 — Playwright Responsive, Route Security & UI Smoke Test
 * Starts local `vite preview` server inside this process, navigates real built bundle
 * across desktop/tablet/mobile viewports (1440px down to 320px), verifies:
 *  - Zero console/page runtime errors
 *  - Auth guard protects all private routes (redirects to /login)
 *  - Login UI hides admin emails, opens/closes Forgot Password cleanly
 *  - Zero horizontal overflow (scrollWidth <= innerWidth) on all viewports
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';

const SHOT_DIR = path.resolve('scratch/v2_shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

let passed = 0;
let failed = 0;
const consoleErrors = [];
const pageErrors = [];

function pass(name, detail = '') {
  passed += 1;
  console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
}
function fail(name, err) {
  failed += 1;
  console.error(`FAIL: ${name} -> ${err?.message || err}`);
}

const previewServer = await preview({
  preview: { port: 4173, strictPort: true, host: '127.0.0.1' },
});
const baseUrl = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });

try {
  // 1. Multi-viewport responsiveness & login UI security checks
  const viewports = [
    { name: 'desktop-1440', width: 1440, height: 900 },
    { name: 'tablet-1024', width: 1024, height: 768 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'mobile-375', width: 375, height: 812 },
    { name: 'mobile-320', width: 320, height: 568 },
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[${vp.name}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => pageErrors.push(`[${vp.name}] ${err.message}`));

    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle', timeout: 20000 });
      await page.waitForSelector('h1', { timeout: 10000 });

      const metrics = await page.evaluate(() => ({
        title: document.title,
        text: document.body.innerText,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      assert.ok(metrics.text.includes('SRI SS GAS AGENCY'), 'Missing agency heading');
      assert.equal(metrics.text.includes('sshk5318@gmail.com'), false, 'Leaked admin email 1 in DOM');
      assert.equal(metrics.text.includes('selvarajkm33@gmail.com'), false, 'Leaked admin email 2 in DOM');
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth,
        `Horizontal overflow detected at ${vp.width}px: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
      );

      if (vp.name === 'desktop-1440' || vp.name === 'mobile-390' || vp.name === 'mobile-320') {
        await page.screenshot({ path: path.join(SHOT_DIR, `login_${vp.name}.png`), fullPage: true });
      }
      pass(`Viewport ${vp.name} renders cleanly with zero overflow & hidden admin emails`, `${metrics.scrollWidth}/${metrics.innerWidth}px`);
    } catch (err) {
      fail(`Viewport ${vp.name}`, err);
    } finally {
      await context.close();
    }
  }

  // 2. Interactive Forgot Password modal & Auth protection across all V2 routes
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[routes] ${msg.text()}`);
  });
  p.on('pageerror', (err) => pageErrors.push(`[routes] ${err.message}`));

  try {
    await p.goto(`${baseUrl}/login`, { waitUntil: 'networkidle', timeout: 20000 });
    await p.getByRole('button', { name: 'Forgot Password?' }).click();
    await p.waitForSelector('text=Reset Administrator Password', { timeout: 5000 });
    await p.screenshot({ path: path.join(SHOT_DIR, 'forgot_password_modal.png'), fullPage: true });
    await p.getByRole('button', { name: 'Cancel' }).click();
    pass('Forgot Password modal opens and cancels cleanly');
  } catch (err) {
    fail('Forgot Password modal interaction', err);
  }

  for (const protectedRoute of ['/', '/customers', '/purchases', '/cylinders', '/supplier-purchases', '/expenses', '/reports', '/settings']) {
    try {
      await p.goto(`${baseUrl}${protectedRoute}`, { waitUntil: 'networkidle', timeout: 15000 });
      await p.waitForURL('**/login', { timeout: 5000 });
      pass(`Protected route ${protectedRoute} enforces login redirect cleanly`);
    } catch (err) {
      fail(`Protected route ${protectedRoute}`, err);
    }
  }

  // 3. Reset Password route validation UI test
  try {
    await p.goto(`${baseUrl}/reset-password`, { waitUntil: 'networkidle', timeout: 15000 });
    await p.waitForSelector('text=Create New Password', { timeout: 5000 });
    const inputs = await p.locator('input[type="password"]').all();
    assert.ok(inputs.length >= 2, 'Reset password inputs missing');
    await inputs[0].fill('weak');
    await inputs[1].fill('weak');
    await p.getByRole('button', { name: /Save New Password/i }).click();
    await p.waitForSelector('text=at least 10 characters', { timeout: 5000 });
    pass('Reset Password UI enforces >=10 char strong password policy');
  } catch (err) {
    fail('Reset Password UI policy check', err);
  }

  await ctx.close();

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    fail('Zero browser console/page runtime errors', new Error([...consoleErrors, ...pageErrors].join('; ')));
  } else {
    pass('Zero browser console/page runtime errors across all viewports and routes');
  }
} finally {
  await browser.close();
  previewServer.httpServer.close();
}

console.log('================================================================');
console.log(`PLAYWRIGHT V2 E2E: ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);
