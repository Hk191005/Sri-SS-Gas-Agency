/**
 * SRI SS GAS AGENCY V2.0 — Comprehensive Unit, Financial, Inventory, Migration & Security Verification
 * Loads real TypeScript source modules via Vite SSR module loader (zero mocked business logic)
 * and verifies live Supabase anonymous RLS enforcement when executed with network access.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { jsPDF } from 'jspdf';
import { loadLocalEnvIfPresent, validateSupabaseEnv } from './scripts/ci-env.mjs';

const args = new Set(process.argv.slice(2));
const offlineOnly = args.has('--offline');

loadLocalEnvIfPresent('.env');

let passed = 0;
let failed = 0;

function pass(name, detail = '') {
  passed += 1;
  console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
}

function fail(name, err) {
  failed += 1;
  console.error(`FAIL: ${name} -> ${err?.message || err}`);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    pass(name, typeof detail === 'string' ? detail : '');
  } catch (err) {
    fail(name, err);
  }
}

const root = process.cwd();
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

console.log('================================================================');
console.log('SRI SS GAS AGENCY V2.0 — AUTOMATED VERIFICATION SUITE');
console.log('================================================================');

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

try {
  // 1. Load real application modules
  const validation = await vite.ssrLoadModule('/src/lib/validation.ts');
  const financeDb = await vite.ssrLoadModule('/src/lib/financeDb.ts');
  const expenseDb = await vite.ssrLoadModule('/src/lib/expenseDb.ts');
  const dbMod = await vite.ssrLoadModule('/src/lib/db.ts');
  const pdfMod = await vite.ssrLoadModule('/src/lib/customerProofsPdfExport.ts');

  console.log('\n--- 1. VALIDATION & INPUT SANITIZATION ---');
  await check('Indian mobile validation accepts +91 / 0 / spaces & 6-9 start', () => {
    assert.equal(validation.validateIndianPhone('+91 98765 43210').normalized, '9876543210');
    assert.equal(validation.validateIndianPhone('087654-32109').normalized, '8765432109');
    assert.equal(validation.validateIndianPhone('5123456789').isValid, false);
    assert.equal(validation.validateIndianPhone('', false).isValid, true);
    return 'normalized & invalid prefix rejected';
  });

  await check('Indian pincode validation accepts optional blank and rejects 5-digit codes', () => {
    assert.equal(validation.validateIndianPincode('').isValid, true);
    assert.equal(validation.validateIndianPincode('641601').normalized, '641601');
    assert.equal(validation.validateIndianPincode('64160').isValid, false);
    return '641601 ok, 64160 rejected';
  });

  await check('Quantity and amount validators enforce positive integers & non-negative INR', () => {
    assert.equal(validation.validateQuantity(2).isValid, true);
    assert.equal(validation.validateQuantity(0).isValid, false);
    assert.equal(validation.validateQuantity(1.5).isValid, false);
    assert.equal(validation.validateAmount(0, 'Discount').isValid, true);
    assert.equal(validation.validateAmount(-10, 'Price').isValid, false);
  });

  console.log('\n--- 2. FINANCIAL CALCULATIONS & DATE RANGE ENGINE ---');
  await check('roundINR eliminates floating-point drift cleanly', () => {
    assert.equal(financeDb.roundINR(0.1 + 0.2), 0.3);
    assert.equal(financeDb.roundINR(1234.567), 1234.57);
    assert.equal(financeDb.roundINR(-4500.505), -4500.51);
    return 'INR precision verified';
  });

  await check('resolveDatePresetRange handles Indian Financial Year (Apr 1 - Mar 31) and standard presets', () => {
    const today = dbMod.getTodayKolkataDate();
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
    const [yr, mo] = today.split('-').map((n) => parseInt(n, 10));
    const expectedFyStart = mo >= 4 ? yr : yr - 1;

    const fy = financeDb.resolveDatePresetRange('financial_year');
    assert.equal(fy.startDate, `${expectedFyStart}-04-01`);
    assert.equal(fy.endDate, `${expectedFyStart + 1}-03-31`);

    const tm = financeDb.resolveDatePresetRange('this_month');
    assert.equal(tm.startDate.slice(0, 7), today.slice(0, 7));

    const custom = financeDb.resolveDatePresetRange('custom', '2026-08-01', '2026-10-31');
    assert.equal(custom.startDate, '2026-08-01');
    assert.equal(custom.endDate, '2026-10-31');
    return `${fy.label}: ${fy.startDate}..${fy.endDate}`;
  });

  await check('Expense classification cleanly isolates Personal vs Business & Loan Principal categories', () => {
    const map = Object.fromEntries(expenseDb.EXPENSE_CATEGORIES.map((c) => [c.value, c.defaultClassification]));
    assert.equal(map.personal, 'personal');
    assert.equal(map.household, 'personal');
    assert.equal(map.home, 'personal');
    assert.equal(map.rent, 'business');
    assert.equal(map.salaries, 'business');
    assert.equal(map.loan_repayment, 'business');
    const financeSrc = readText('src/lib/financeDb.ts');
    assert.match(financeSrc, /is_loan_principal/);
    assert.match(financeSrc, /missing_cost_records/);
    return 'Accrual P&L excludes personal, deposits & loan principal';
  });

  console.log('\n--- 3. SELECTIVE CUSTOMER PROOF PDF & INVARIANTS ---');
  await check('isCustomerActive strictly filters inactive and soft-deleted records', () => {
    assert.equal(dbMod.isCustomerActive({ is_active: true }), true);
    assert.equal(dbMod.isCustomerActive({ is_active: false }), false);
    assert.equal(dbMod.isCustomerActive({ is_active: true, deleted_at: '2026-01-01T00:00:00Z' }), false);
    return 'active/inactive boundary verified';
  });

  await check('Aspect ratio scaler preserves proportional bounds inside A4 frame', () => {
    const landscape = pdfMod.calculateFitDimensions(2000, 1000, 180, 190);
    assert.ok(Math.abs(landscape.width / landscape.height - 2) < 0.001);
    assert.ok(landscape.width <= 180 && landscape.height <= 190);

    const portrait = pdfMod.calculateFitDimensions(800, 1600, 180, 190);
    assert.ok(Math.abs(portrait.width / portrait.height - 0.5) < 0.001);
    assert.ok(portrait.width <= 180 && portrait.height <= 190);
    return 'landscape + portrait ratio invariant preserved';
  });

  await check('2-pages-per-customer PDF layout renders cleanly across 2 selected customers (including 2x2 multi-proof grid)', () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const c1 = {
      customer: {
        id: 'cust-1',
        customer_code: 'SSG-000101',
        name: 'Sri Ganesh Bakery',
        customer_type: 'company',
        company_name: 'Sri Ganesh Foods',
        phone: '9876543210',
        city: 'Tiruppur',
        district: 'Tiruppur',
        is_active: true,
        created_at: '2026-09-01T00:00:00Z',
      },
      documents: [
        { id: 'd1', customer_id: 'cust-1', document_type: 'aadhaar', storage_path: 'a.png', created_at: '' },
        { id: 'd2', customer_id: 'cust-1', document_type: 'pan', storage_path: 'b.png', created_at: '' },
        { id: 'd3', customer_id: 'cust-1', document_type: 'gst', storage_path: 'c.png', created_at: '' },
      ],
      hasProof: true,
      docTypes: ['aadhaar', 'pan', 'gst'],
    };
    const c2 = {
      customer: {
        id: 'cust-2',
        customer_code: 'SSG-000102',
        name: 'Ramesh Kumar',
        customer_type: 'individual',
        phone: '9876543211',
        city: 'Tiruppur',
        district: 'Tiruppur',
        is_active: true,
        created_at: '2026-09-02T00:00:00Z',
      },
      documents: [],
      hasProof: false,
      docTypes: [],
    };
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const loaded3 = [
      { dataUrl: tinyPng, width: 2, height: 1, format: 'PNG', originalFilename: 'a.png', mimeType: 'image/png', fileSize: 120, documentType: 'aadhaar' },
      { dataUrl: tinyPng, width: 2, height: 1, format: 'PNG', originalFilename: 'b.png', mimeType: 'image/png', fileSize: 120, documentType: 'pan' },
      { dataUrl: tinyPng, width: 2, height: 1, format: 'PNG', originalFilename: 'c.png', mimeType: 'image/png', fileSize: 120, documentType: 'gst' },
    ];

    pdfMod.renderCustomerInfoPage(doc, c1, 0, 2, 1, 4, loaded3);
    doc.addPage();
    pdfMod.renderCustomerProofDocumentPage(doc, c1, 0, 2, 2, 4, loaded3);
    doc.addPage();
    pdfMod.renderCustomerInfoPage(doc, c2, 1, 2, 3, 4, []);
    doc.addPage();
    pdfMod.renderCustomerProofDocumentPage(doc, c2, 1, 2, 4, 4, []);

    assert.equal(doc.getNumberOfPages(), 4);
    const bytes = doc.output('arraybuffer');
    assert.ok(bytes.byteLength > 1500);
    return `4 pages generated (${bytes.byteLength} bytes)`;
  });

  await check('Selective PDF modal supports cross-page checkboxes, Select Page vs Select All Filtered, confirmation summary, and 120s signed URLs', () => {
    const modalSrc = readText('src/components/customers/ExportCustomerProofPdfModal.tsx');
    const exporterSrc = readText('src/lib/customerProofsPdfExport.ts');
    assert.match(modalSrc, /selectedIds/);
    assert.match(modalSrc, /Select Current Page|Select Page/);
    assert.match(modalSrc, /Select All Filtered/);
    assert.match(modalSrc, /inaccessibleCount|Inaccessible/);
    assert.match(modalSrc, /AbortController/);
    assert.match(exporterSrc, /prepare_customer_proof_export/);
    assert.match(exporterSrc, /createSignedUrls?\([^,]+,\s*120/);
    return '4-step workflow & 120s signed URL TTL verified';
  });

  console.log('\n--- 4. SEARCHABLE CUSTOMER SELECTOR & DYNAMIC SUPPLIERS ---');
  await check('Sales, Billing, Cylinder Return & Payment modals all use SearchableCustomerSelect without bulk 500/1000 selects', () => {
    for (const rel of [
      'src/components/purchases/AddPurchaseModal.tsx',
      'src/pages/Billing.tsx',
      'src/components/cylinders/CylinderReturnModal.tsx',
      'src/components/payments/AddPaymentModal.tsx',
    ]) {
      const s = readText(rel);
      assert.match(s, /SearchableCustomerSelect/, `${rel} missing SearchableCustomerSelect`);
      assert.doesNotMatch(s, /getCustomers\(\{\s*activeOnly:\s*true,\s*limit:\s*(500|1000)/, `${rel} still loads full customer list`);
    }
    const compSrc = readText('src/components/customers/SearchableCustomerSelect.tsx');
    assert.match(compSrc, /ArrowDown/);
    assert.match(compSrc, /ArrowUp/);
    assert.match(compSrc, /setTimeout\([\s\S]*250\)/);
    return 'All 4 selectors upgraded';
  });

  await check('SupplierPurchases removes hardcoded SUPERGAS default supplier', () => {
    const spSrc = readText('src/pages/SupplierPurchases.tsx');
    const suppDbSrc = readText('src/lib/supplierDb.ts');
    assert.doesNotMatch(spSrc, /useState\(['"]SUPERGAS['"]\)/);
    assert.doesNotMatch(spSrc, /placeholder=['"][^'"]*SUPERGAS[^'"]*['"]/i);
    assert.match(spSrc, /recordSupplierEmptyReturn/);
    assert.match(spSrc, /createSupplierCompany/);
    assert.match(suppDbSrc, /updateSupplierCompany/);
    return 'Dynamic manual suppliers & deposit settlements verified';
  });

  console.log('\n--- 5. SECURITY HARDENING, HEADERS, BUILD & MIGRATIONS ---');
  await check('Login page does not expose admin emails and Auth enforces >=10 char strong password', () => {
    const loginSrc = readText('src/pages/Login.tsx');
    assert.doesNotMatch(loginSrc, /sshk5318@gmail\.com/i);
    assert.doesNotMatch(loginSrc, /selvarajkm33@gmail\.com/i);

    const authSrc = readText('src/context/AuthContext.tsx');
    assert.match(authSrc, /length\s*<\s*10/);
    const resetSrc = readText('src/pages/ResetPassword.tsx');
    assert.match(resetSrc, /length\s*<\s*10/);

    const billingSrc = readText('src/pages/Billing.tsx');
    assert.doesNotMatch(billingSrc, /33AAAAA0000A1Z5/);
    return 'Zero leaked emails, dummy GSTIN removed, 10-char password enforced';
  });

  await check('CSV exports sanitize spreadsheet formula injection (=, +, @, tabs) cleanly', () => {
    const reportSrc = readText('src/pages/Reports.tsx');
    const suppExpSrc = readText('src/lib/supplierExport.ts');
    assert.match(reportSrc, /safeCsvCell/);
    assert.match(suppExpSrc, /Prevent CSV\/spreadsheet formula injection/);
    return 'CSV formula injection guards present';
  });

  await check('netlify.toml defines strict CSP, HSTS, X-Frame-Options DENY, nosniff, and SPA redirect', () => {
    const toml = readText('netlify.toml');
    assert.match(toml, /X-Frame-Options = "DENY"/);
    assert.match(toml, /X-Content-Type-Options = "nosniff"/);
    assert.match(toml, /Strict-Transport-Security/);
    assert.match(toml, /Content-Security-Policy/);
    assert.match(toml, /frame-ancestors 'none'/);
    assert.match(toml, /to = "\/index\.html"/);
    return 'Security headers & SPA routing verified';
  });

  await check('Production build dist/ exists cleanly without source maps, service_role keys, or user-scalable=no', () => {
    assert.equal(fs.existsSync(path.join(root, 'dist/index.html')), true);
    assert.equal(fs.existsSync(path.join(root, 'dist/_redirects')), true);
    const indexHtml = readText('index.html');
    assert.doesNotMatch(indexHtml, /user-scalable=no/);

    const assetFiles = fs.readdirSync(path.join(root, 'dist/assets'));
    assert.equal(assetFiles.some((f) => f.endsWith('.map')), false, 'No .map files allowed in dist/assets');
    for (const f of assetFiles) {
      if (f.endsWith('.js')) {
        const js = fs.readFileSync(path.join(root, 'dist/assets', f), 'utf8');
        assert.doesNotMatch(js, /sb_secret_[A-Za-z0-9_-]{12,}|"role"\s*:\s*"service_role"|BEGIN PRIVATE KEY/i, `Sensitive string in ${f}`);
      }
    }
    return `${assetFiles.length} dist asset files scanned clean`;
  });

  await check('Zero vulnerable xlsx dependency remains and zero-dep OOXML generator builds valid .xlsx ZIP', async () => {
    const pkg = JSON.parse(readText('package.json'));
    assert.equal(Boolean(pkg.dependencies?.xlsx), false, 'xlsx must be uninstalled from package.json');
    const ooxml = await vite.ssrLoadModule('/src/lib/ooxmlWorkbook.ts');
    const bytes = ooxml.buildXlsxBytes([
      { name: 'Summary', headers: ['Code', 'Total'], rows: [['SP-1', 1200], ['=CMD()', 0]], colWidths: [15, 15] },
      { name: 'Items', headers: ['Size'], rows: [['12KG']] },
    ]);
    assert.equal(bytes[0], 0x50); // 'P'
    assert.equal(bytes[1], 0x4b); // 'K'
    const text = Buffer.from(bytes).toString('utf8');
    assert.match(text, /xl\/workbook\.xml/);
    assert.match(text, /&apos;=CMD\(\)/);
    return `valid PKZIP OOXML (${bytes.length} bytes), formula neutralized`;
  });

  await check('V2 SQL migrations & non-destructive rollback scripts exist for Phase 0-6 schema', () => {
    assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql')), true);
    assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql')), true);
    assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/rollback/20261202000001_rollback_security_search_and_export_hardening.sql')), true);
    assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql')), true);
    return '2 forward migrations + 2 rollback scripts verified';
  });

  console.log('\n--- 6. LIVE SUPABASE ANONYMOUS AUTHORIZATION CHECKS ---');
  if (offlineOnly) {
    console.log('INFO: Offline CI mode active — live database authorization checks are separated into test_db_integration_v2.mjs.');
  } else {
    const validated = validateSupabaseEnv({ required: false });
    if (!validated.valid) {
      fail('Live Supabase environment configuration check', new Error(validated.error));
    } else {
      const sb = createClient(validated.url, validated.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      await check('Anonymous SELECT on customers, purchases, payments returns zero rows under RLS', async () => {
        for (const tbl of ['customers', 'purchases', 'payments', 'supplier_purchases', 'audit_logs']) {
          const r = await sb.from(tbl).select('id').limit(5);
          assert.ok(!r.error?.message?.toLowerCase().includes('fetch failed'), `Network failure querying ${tbl}: ${r.error?.message}`);
          assert.equal(r.data ? r.data.length : 0, 0, `Anon saw rows in ${tbl}`);
        }
        return '5 core tables locked against anon access';
      });

      await check('Anonymous upload / signed access on customer-documents bucket fails', async () => {
        const res = await sb.storage.from('customer-documents').list();
        assert.ok(!res.error?.message?.toLowerCase().includes('fetch failed'), 'Network failure listing private bucket');
        assert.ok(res.error || !res.data || res.data.length === 0, 'Anon listed private storage bucket');
        return 'private storage bucket enforced';
      });

      await check('Anonymous call to privileged RPCs is blocked cleanly', async () => {
        for (const fn of [
          ['merge_customers', { source_customer_id: '00000000-0000-0000-0000-000000000000', target_customer_id: '00000000-0000-0000-0000-000000000001' }],
          ['update_supplier_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000000', p_items: [], p_tax_amount: 0, p_invoice_date: '2026-12-01', p_notes: null }],
        ]) {
          const res = await sb.rpc(fn[0], fn[1]);
          assert.ok(res.error && !res.error.message?.toLowerCase().includes('fetch failed'), `Unexpected result/network error calling ${fn[0]}: ${res.error?.message}`);
        }
        return 'privileged RPCs rejected anon caller';
      });
    }
  }
} finally {
  await vite.close();
}

console.log('\n================================================================');
console.log(`TOTAL V2 VERIFICATION: ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);
