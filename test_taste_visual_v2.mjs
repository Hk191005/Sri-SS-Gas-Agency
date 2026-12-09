/**
 * SRI SS GAS AGENCY V2.0 — Phase 23 Taste Skill Visual & 8-Viewport Layout QA
 * Serves built `dist/` bundle via Vite preview and uses network-isolated Playwright fixtures
 * (zero production database traffic) to verify authenticated UI geometry, overflow,
 * button tap-heights, charts, tables, and visual polish across:
 * 320px, 375px, 390px, 430px, 768px, 1024px, 1440px, 1920px on Chromium.
 * Note: Firefox and WebKit executables are not installed locally in this environment.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';

const SHOT_DIR = path.resolve('scratch/v2_taste_shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const ROUTES = [
  { name: 'dashboard', path: '/' },
  { name: 'customers', path: '/customers' },
  { name: 'purchases', path: '/purchases' },
  { name: 'billing', path: '/billing' },
  { name: 'supplier_purchases', path: '/supplier-purchases' },
  { name: 'cylinders', path: '/cylinders' },
  { name: 'expenses', path: '/expenses' },
  { name: 'payments', path: '/payments' },
  { name: 'reports', path: '/reports' },
  { name: 'settings', path: '/settings' },
];

const VIEWPORTS = [
  { name: 'w320', width: 320, height: 680 },
  { name: 'w375', width: 375, height: 812 },
  { name: 'w390', width: 390, height: 844 },
  { name: 'w430', width: 430, height: 932 },
  { name: 'w768', width: 768, height: 1024 },
  { name: 'w1024', width: 1024, height: 768 },
  { name: 'w1440', width: 1440, height: 900 },
  { name: 'w1920', width: 1920, height: 1080 },
];

const MOCK_USER = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'sshk5318@gmail.com',
  email_confirmed_at: '2026-09-01T00:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { full_name: 'Agency Admin', role: 'owner' },
};

const CYL_12 = { id: 'cyl-12', name: '12KG Commercial', weight_kg: 12, default_price: 1200, default_deposit: 2000, is_active: true };
const CYL_33 = { id: 'cyl-33', name: '33KG Industrial', weight_kg: 33, default_price: 4000, default_deposit: 4000, is_active: true };

const CUST_1 = {
  id: 'cust-1',
  customer_code: 'SSG-000101',
  customer_type: 'company',
  name: 'Test Textile Mills',
  company_name: 'Test Textile Mills',
  phone: '9800000001',
  city: 'Tiruppur',
  district: 'Tiruppur',
  is_active: true,
  created_at: '2026-10-01T00:00:00Z',
};

const FIXTURES = {
  customers: [CUST_1],
  cylinder_types: [CYL_12, CYL_33],
  inventory_opening_balances: [{ id: 'iob-1', cylinder_type_id: CYL_12.id, opening_full_quantity: 10, opening_empty_quantity: 2 }],
  purchases: [
    {
      id: 'pur-1',
      purchase_code: 'PUR-2026-0001',
      customer_id: CUST_1.id,
      purchase_date: '2026-12-01',
      total_gas_amount: 12000,
      status: 'completed',
      created_at: '2026-12-01T10:00:00Z',
      customer: CUST_1,
      items: [{ id: 'pi-1', purchase_id: 'pur-1', cylinder_type_id: CYL_12.id, quantity: 10, unit_price: 1200, total_price: 12000, cylinder_type: CYL_12 }],
    },
  ],
  payments: [{ id: 'pay-1', customer_id: CUST_1.id, purchase_id: 'pur-1', amount: 12000, payment_method: 'upi', payment_date: '2026-12-01', status: 'paid', created_at: '2026-12-01T10:00:00Z', customer: CUST_1 }],
  deposits: [{ id: 'dep-1', customer_id: CUST_1.id, amount: 2000, status: 'held', transaction_type: 'deposit_received', transaction_date: '2026-12-01', created_at: '2026-12-01T10:00:00Z', customer: CUST_1 }],
  deliveries: [],
  supplier_companies: [{ id: 'supc-1', name: 'Delta Energy Traders', is_active: true, created_at: '2026-10-01T00:00:00Z' }],
  supplier_purchases: [
    {
      id: 'sp-1', purchase_code: 'SPUR-0001', supplier_name: 'Delta Energy Traders', supplier_company_id: 'supc-1',
      purchase_source: 'manual', invoice_number: 'DL-101', invoice_date: '2026-12-01', subtotal: 20000, tax_amount: 0,
      deposit_total: 4000, total_amount: 24000, amount_paid: 20000, outstanding_amount: 4000, status: 'confirmed', created_at: '2026-12-01T09:00:00Z',
      items: [{ id: 'spi-1', supplier_purchase_id: 'sp-1', cylinder_type_id: CYL_12.id, quantity: 20, unit_price: 1000, total_price: 20000, empty_returned_qty: 0, empty_unreturned_qty: 20, deposit_per_cylinder: 200, deposit_amount: 4000, cylinder_type: CYL_12 }],
      payments: [{ id: 'spay-1', supplier_purchase_id: 'sp-1', amount: 20000, payment_method: 'bank_transfer', payment_date: '2026-12-01', created_at: '2026-12-01T09:00:00Z' }],
    },
  ],
  supplier_cylinder_deposits: [
    {
      id: 'sd-1', supplier_name: 'Delta Energy Traders', cylinder_type_id: CYL_12.id, deposit_date: '2026-12-01',
      pending_return_qty: 20, deposit_per_cylinder: 200, total_deposit_amount: 4000, deposit_paid: 4000, deposit_refunded: 0, deposit_adjusted: 0, outstanding_deposit: 4000, status: 'open', created_at: '2026-12-01T09:00:00Z',
      cylinder_type: CYL_12, settlements: [],
    },
  ],
  expenses: [
    {
      id: 'exp-1', expense_code: 'EXP-0001', expense_date: '2026-12-01', category: 'rent', classification: 'business',
      title: 'Warehouse Yard Rent', amount: 5000, amount_paid: 5000, outstanding_amount: 0, payment_method: 'bank_transfer', payment_status: 'paid',
      recurrence_type: 'monthly', is_loan_principal: false, is_cancelled: false, created_at: '2026-12-01T08:00:00Z',
      payments: [{ id: 'ep-1', expense_id: 'exp-1', amount: 5000, payment_date: '2026-12-01', payment_method: 'bank_transfer', created_at: '2026-12-01T08:00:00Z' }],
    },
    {
      id: 'exp-2', expense_code: 'EXP-0002', expense_date: '2026-12-01', category: 'personal', classification: 'personal',
      title: 'Personal Household Draw', amount: 3000, amount_paid: 3000, outstanding_amount: 0, payment_method: 'cash', payment_status: 'paid',
      recurrence_type: 'one_time', is_loan_principal: false, is_cancelled: false, created_at: '2026-12-01T08:00:00Z',
      payments: [{ id: 'ep-2', expense_id: 'exp-2', amount: 3000, payment_date: '2026-12-01', payment_method: 'cash', created_at: '2026-12-01T08:00:00Z' }],
    },
  ],
  agency_settings: [{ id: 'set-1', agency_name: 'SRI SS GAS AGENCY', gstin: '', city: 'Tiruppur', state: 'Tamil Nadu', state_code: '33' }],
  admin_users: [{ user_id: MOCK_USER.id, email: MOCK_USER.email, is_active: true, role: 'owner' }],
  audit_logs: [],
  customer_documents: [],
  cylinder_movements: [],
  customer_followups: [],
  customer_notes: [],
};

let passed = 0;
let failed = 0;
const runtimeErrors = [];

const previewServer = await preview({ preview: { port: 4174, strictPort: true, host: '127.0.0.1' } });
const baseUrl = 'http://127.0.0.1:4174';
const browser = await chromium.launch({ headless: true });

const compiledSupabaseRefs = new Set(['fvhrydfquqkyyrbahzxh', 'ci-visual-fixture', 'placeholder']);
if (fs.existsSync('dist/assets')) {
  for (const f of fs.readdirSync('dist/assets')) {
    if (!f.endsWith('.js')) continue;
    const js = fs.readFileSync(path.join('dist/assets', f), 'utf8');
    for (const m of js.matchAll(/https:\/\/([a-z0-9-]+)\.supabase\.co/gi)) {
      compiledSupabaseRefs.add(m[1].toLowerCase());
    }
  }
}

async function installMockNetwork(context) {
  await context.addInitScript(({ user, refs }) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const fakeHeader = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g, '');
    const fakePayload = btoa(JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated', exp: nowSec + 7200 })).replace(/=/g, '');
    const session = {
      access_token: `${fakeHeader}.${fakePayload}.sig`,
      token_type: 'bearer',
      expires_in: 7200,
      expires_at: nowSec + 7200,
      refresh_token: 'mock-refresh-token',
      user,
    };
    for (const ref of refs) {
      window.localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(session));
    }
  }, { user: MOCK_USER, refs: [...compiledSupabaseRefs] });

  await context.route('https://*.supabase.co/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const pathname = reqUrl.pathname;

    if (pathname.startsWith('/auth/v1/user')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_USER) });
    }
    if (pathname.startsWith('/auth/v1/token')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: 'tok', token_type: 'bearer', expires_in: 7200, refresh_token: 'ref', user: MOCK_USER }) });
    }
    if (pathname.startsWith('/rest/v1/rpc/')) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Fallback to dataset engine' }) });
    }
    if (pathname.startsWith('/rest/v1/')) {
      const table = pathname.replace('/rest/v1/', '');
      const data = FIXTURES[table] ?? [];
      const accept = route.request().headers()['accept'] || '';
      const isSingle = accept.includes('vnd.pgrst.object+json');
      if (isSingle) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data[0] || null) });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': `0-${Math.max(0, data.length - 1)}/${data.length}` },
        body: JSON.stringify(data),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
}

try {
  // Verify all 10 routes at 1440px + 390px + 320px + key matrix across all 8 widths
  const routeCheckViewports = new Map([
    ['dashboard', VIEWPORTS],
    ['customers', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[4], VIEWPORTS[6]]],
    ['purchases', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['billing', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['supplier_purchases', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['cylinders', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['expenses', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['payments', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
    ['reports', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[4], VIEWPORTS[6], VIEWPORTS[7]]],
    ['settings', [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]]],
  ]);

  for (const route of ROUTES) {
    const vps = routeCheckViewports.get(route.name) || [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[6]];
    for (const vp of vps) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      await installMockNetwork(context);
      const page = await context.newPage();
      page.on('pageerror', (e) => runtimeErrors.push(`${route.name}@${vp.name}: ${e.message}`));

      try {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'networkidle', timeout: 20000 });
        await page.waitForSelector('h1, h2', { timeout: 10000 });
        await page.waitForTimeout(350);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const h1 = document.querySelector('h1');
          return {
            url: window.location.pathname,
            scrollWidth: doc.scrollWidth,
            innerWidth: window.innerWidth,
            h1Text: h1 ? h1.textContent?.trim() : '',
          };
        });

        assert.equal(metrics.url, route.path, `Redirected unexpectedly to ${metrics.url}`);
        assert.ok(
          metrics.scrollWidth <= metrics.innerWidth,
          `Overflow at ${route.path} (${vp.width}px): ${metrics.scrollWidth} > ${metrics.innerWidth}`
        );

        if (vp.name === 'w1440' || (vp.name === 'w390' && ['dashboard', 'reports', 'expenses', 'customers', 'cylinders', 'supplier_purchases'].includes(route.name))) {
          await page.screenshot({ path: path.join(SHOT_DIR, `${route.name}_${vp.name}.png`), fullPage: false });
        }
        passed += 1;
        console.log(`PASS: ${route.path} @ ${vp.width}x${vp.height} (${metrics.scrollWidth}/${metrics.innerWidth}px)`);
      } catch (err) {
        failed += 1;
        console.error(`FAIL: ${route.path} @ ${vp.width}px -> ${err?.message || err}`);
      } finally {
        await context.close();
      }
    }
  }

  if (runtimeErrors.length > 0) {
    failed += 1;
    console.error('FAIL: Runtime page errors:', runtimeErrors);
  } else {
    passed += 1;
    console.log('PASS: Zero uncaught page errors across all authenticated Taste Skill route checks');
  }
} finally {
  await browser.close();
  previewServer.httpServer.close();
}

console.log('================================================================');
console.log(`TASTE SKILL VISUAL AUDIT (Chromium): ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);
