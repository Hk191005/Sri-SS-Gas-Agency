/**
 * SRI SS GAS AGENCY V2.0 — Isolated Staging Database Integration Suite
 *
 * Executes live PostgreSQL + GoTrue + PostgREST + Storage-API verification
 * against an isolated staging Supabase instance (`STAGING_SUPABASE_URL`,
 * `STAGING_SUPABASE_ANON_KEY`).
 *
 * Refuses to execute write/CRUD tests against the production project (`fvhrydfquqkyyrbahzxh`).
 * Fails cleanly (exit 2) when staging credentials or mandatory release-gate
 * test accounts are missing.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { loadLocalEnvIfPresent, validateSupabaseEnv } from './scripts/ci-env.mjs';

loadLocalEnvIfPresent('.env');

const requireFullAuth = process.argv.includes('--require-full-auth');
const testRunId = crypto.randomBytes(4).toString('hex');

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

console.log('================================================================');
console.log('SRI SS GAS AGENCY V2.0 — STAGING DATABASE INTEGRATION TESTS');
console.log('================================================================');

const staging = validateSupabaseEnv({ preferStaging: true, required: false });
if (!staging.valid) {
  console.error(`BLOCKED: ${staging.error}`);
  console.error('Database integration tests require isolated staging Supabase credentials and cannot qualify production readiness while blocked.');
  process.exit(2);
}

const adminEmail = (process.env.STAGING_TEST_ADMIN_EMAIL || '').trim();
const adminPassword = process.env.STAGING_TEST_ADMIN_PASSWORD || '';
const nonAdminEmail = (process.env.STAGING_TEST_USER_EMAIL || '').trim();
const nonAdminPassword = process.env.STAGING_TEST_USER_PASSWORD || '';
const unconfirmedEmail = (process.env.STAGING_TEST_UNCONFIRMED_EMAIL || '').trim();
const unconfirmedPassword = process.env.STAGING_TEST_UNCONFIRMED_PASSWORD || '';
const disabledAdminEmail = (process.env.STAGING_TEST_DISABLED_ADMIN_EMAIL || '').trim();
const disabledAdminPassword = process.env.STAGING_TEST_DISABLED_ADMIN_PASSWORD || '';

if (requireFullAuth && (!adminEmail || !adminPassword || !nonAdminEmail || !nonAdminPassword)) {
  console.error(
    'BLOCKED: --require-full-auth requires STAGING_TEST_ADMIN_EMAIL, STAGING_TEST_ADMIN_PASSWORD, STAGING_TEST_USER_EMAIL, and STAGING_TEST_USER_PASSWORD.'
  );
  process.exit(2);
}

console.log(`Target staging host: ${staging.maskedHost} (anon key len ${staging.keyLength}, run=${testRunId})`);

const anon = createClient(staging.url, staging.anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ============================================================================
// 1. ANONYMOUS & INVALID TOKEN AUTHORIZATION TESTS
// ============================================================================
await check('Anonymous SELECT returns zero rows across core & V2 tables', async () => {
  for (const table of [
    'customers',
    'purchases',
    'payments',
    'supplier_purchases',
    'audit_logs',
    'cylinder_types',
    'admin_users',
    'expenses',
    'expense_payments',
    'inventory_ledger',
    'supplier_cylinder_deposits',
    'supplier_deposit_settlements',
  ]) {
    const res = await anon.from(table).select('*', { count: 'exact', head: true });
    assert.ok(!res.error?.message?.toLowerCase().includes('fetch failed'), `Network failure checking ${table}`);
    assert.equal(res.count || 0, 0, `Anon saw rows in ${table}`);
  }
  return 'All 12 core & V2 tables isolated from anon';
});

await check('Anonymous REST INSERT/UPDATE into customers, admin_users & audit_logs is rejected by RLS', async () => {
  const cRes = await anon.from('customers').insert({ customer_type: 'individual', name: 'CI Probe', phone: '9000000000' });
  assert.ok(cRes.error, 'Anon unexpectedly inserted customer');
  const aRes = await anon.from('audit_logs').insert({ action: 'probe', entity_type: 'test' });
  assert.ok(aRes.error, 'Anon unexpectedly inserted audit log');
  const admRes = await anon.from('admin_users').insert({ user_id: '00000000-0000-0000-0000-000000000099', email: 'hack@test.local', is_active: true });
  assert.ok(admRes.error, 'Anon unexpectedly inserted admin_users row');
  return 'RLS rejected anonymous writes cleanly';
});

await check('Invalid bearer JWT is rejected with HTTP 401 by PostgREST', async () => {
  const resp = await fetch(`${staging.url}/rest/v1/customers?select=id&limit=1`, {
    headers: { apikey: staging.anonKey, Authorization: 'Bearer invalid.jwt.token' },
  });
  assert.equal(resp.status, 401);
  return 'HTTP 401 confirmed';
});

await check('Private storage buckets reject anonymous listing & object fetch', async () => {
  for (const bucket of ['customer-documents', 'supplier-bills', 'expense-receipts']) {
    const res = await anon.storage.from(bucket).list();
    assert.ok(res.error || !res.data || res.data.length === 0, `Anon listed private bucket ${bucket}`);
  }
  return 'customer-documents, supplier-bills & expense-receipts locked';
});

await check('Anonymous callers cannot invoke privileged V1 or V2 RPCs', async () => {
  const rpcs = [
    ['merge_customers', { p_primary_id: '00000000-0000-0000-0000-000000000001', p_duplicate_id: '00000000-0000-0000-0000-000000000002' }],
    ['search_customers_for_sale', { p_query: 'test' }],
    ['prepare_customer_proof_export', { p_customer_ids: null }],
    ['get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' }],
    ['get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' }],
    ['create_expense_v2', { p_title: 'Anon', p_category: 'Rent', p_classification: 'business', p_amount: 100 }],
    ['create_sale_transaction_v2', { p_customer_id: '00000000-0000-0000-0000-000000000001', p_purchase_date: '2026-12-01', p_items: [] }],
  ];
  for (const [fn, params] of rpcs) {
    const { error } = await anon.rpc(fn, params);
    assert.ok(error && !error.message?.toLowerCase().includes('fetch failed'), `Anon call not rejected for ${fn}`);
  }
  return '7 privileged RPCs verified against anon execution';
});

// ============================================================================
// 2. NON-ADMIN AUTHENTICATED USER & ACCOUNT STATE TESTS
// ============================================================================
if (nonAdminEmail && nonAdminPassword) {
  await check('Non-admin authenticated user blocked from tables, admin escalation, storage & RPCs', async () => {
    const userClient = createClient(staging.url, staging.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const login = await userClient.auth.signInWithPassword({ email: nonAdminEmail, password: nonAdminPassword });
    assert.ok(!login.error && login.data.session, `Staging non-admin sign-in failed: ${login.error?.message}`);
    const uid = login.data.user.id;

    // Cannot read restricted tables
    for (const table of ['customers', 'purchases', 'expenses', 'inventory_ledger', 'admin_users', 'audit_logs']) {
      const r = await userClient.from(table).select('id').limit(1);
      assert.equal(r.data?.length || 0, 0, `Non-admin read rows from ${table}`);
    }

    // Cannot elevate self into admin_users or admin_config
    const esc1 = await userClient.from('admin_users').insert({ user_id: uid, email: nonAdminEmail, is_active: true });
    assert.ok(esc1.error, 'Non-admin inserted themselves into admin_users');
    const esc2 = await userClient.from('admin_config').upsert({ id: 1, admin_user_id: uid });
    assert.ok(esc2.error, 'Non-admin updated admin_config');

    // Cannot invoke SECURITY DEFINER RPCs
    for (const [fn, params] of [
      ['get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' }],
      ['get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' }],
      ['search_customers_for_sale', { p_query: 'a' }],
      ['prepare_customer_proof_export', { p_customer_ids: null }],
      ['create_expense_v2', { p_title: 'Hack', p_category: 'Rent', p_classification: 'business', p_amount: 500 }],
      ['update_inventory_opening_balances', { p_balances: [] }],
      ['cancel_supplier_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000001', p_reason: 'hack' }],
      ['delete_supplier_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000001' }],
      ['reconcile_inventory_cutover_v2', { p_cutover_date: '2026-12-18', p_balances: [{ cylinder_type_id: '00000000-0000-0000-0000-000000000001', physical_full: 1 }], p_reason: 'hacked' }],
    ]) {
      const res = await userClient.rpc(fn, params);
      assert.ok(res.error, `Non-admin unexpectedly executed RPC ${fn}`);
    }

    // Cannot list or upload to private storage buckets
    const listRes = await userClient.storage.from('customer-documents').list();
    assert.ok(listRes.error || (listRes.data && listRes.data.length === 0), 'Non-admin listed customer-documents');
    const uploadRes = await userClient.storage
      .from('customer-documents')
      .upload(`unauthorized/${testRunId}.png`, new Uint8Array([137, 80, 78, 71]), { contentType: 'image/png' });
    assert.ok(uploadRes.error, 'Non-admin uploaded into customer-documents');

    await userClient.auth.signOut();
    return 'Non-admin denied across 6 tables, privilege escalation, 8 RPCs, and storage';
  });
}

if (unconfirmedEmail && unconfirmedPassword) {
  await check('Unconfirmed account cannot sign in or obtain session', async () => {
    const c = createClient(staging.url, staging.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const res = await c.auth.signInWithPassword({ email: unconfirmedEmail, password: unconfirmedPassword });
    assert.ok(res.error || !res.data.session, 'Unconfirmed account unexpectedly logged in');
    return `Rejected: ${res.error?.message || 'no session'}`;
  });
}

if (disabledAdminEmail && disabledAdminPassword) {
  await check('Disabled admin account (is_active=false / banned) has zero data/RPC access', async () => {
    const c = createClient(staging.url, staging.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await c.auth.signInWithPassword({ email: disabledAdminEmail, password: disabledAdminPassword });
    if (login.error || !login.data.session) {
      return `Blocked at auth layer: ${login.error?.message}`;
    }
    const cust = await c.from('customers').select('id').limit(1);
    assert.equal(cust.data?.length || 0, 0, 'Inactive admin still read customers');
    const fin = await c.rpc('get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
    assert.ok(fin.error, 'Inactive admin still executed financial report RPC');
    await c.auth.signOut();
    return 'Inactive admin denied by RLS & is_admin()';
  });
}

// ============================================================================
// 3. AUTHORIZED ADMIN E2E WORKFLOWS, LEDGER, FINANCIALS & CONCURRENCY TESTS
// ============================================================================
if (adminEmail && adminPassword) {
  const adminClient = createClient(staging.url, staging.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await adminClient.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  if (login.error || !login.data.session) {
    fail('Authorized staging admin sign-in', login.error || new Error('No session returned'));
  } else {
    pass('Authorized staging admin signed in with live JWT');

    let testCylTypeId = null;
    let testCustomerId = null;
    let testInactiveCustId = null;
    let testSupPurId = null;
    let testSupDepositId = null;
    let testSaleId = null;
    let secondSaleId = null;
    let uploadedProofPath = null;
    let beforeNovReport = null;

    // Capture baseline Nov financial snapshot (so deltas stay exact even on non-empty staging DBs)
    {
      const baseRep = await adminClient.rpc('get_financial_report_v2', {
        p_start_date: '2026-11-01',
        p_end_date: '2026-11-30',
      });
      if (!baseRep.error && baseRep.data) {
        beforeNovReport = baseRep.data;
      }
    }

    // 3A. Synthetic cylinder type (0 opening stock) for exact controlled reconciliation
    await check('Create synthetic isolated test cylinder type (opening stock = 0)', async () => {
      const { data, error } = await adminClient
        .from('cylinder_types')
        .insert({
          name: `E2E-${testRunId}`,
          weight_kg: 19,
          default_price: 1200,
          is_active: true,
        })
        .select()
        .single();
      assert.ok(!error && data?.id, `Failed creating test cylinder_types row: ${error?.message}`);
      testCylTypeId = data.id;
      return `Created ${data.name} (${testCylTypeId})`;
    });

    // 3B. Customer creation, editing, XSS persistence check, search & exclusion of inactive
    await check('Create/edit synthetic customers & verify case-insensitive paginated search', async () => {
      const xssPayload = `Synthetic Buyer <script>alert(1)</script> ${testRunId}`;
      const c1 = await adminClient
        .from('customers')
        .insert({
          customer_type: 'company',
          name: xssPayload,
          company_name: `Apex Foundry ${testRunId}`,
          phone: '9876500111',
          city: 'Tiruppur',
          area1: 'Avinashi Road',
          is_active: true,
        })
        .select()
        .single();
      assert.ok(!c1.error && c1.data?.id, `Create active customer failed: ${c1.error?.message}`);
      testCustomerId = c1.data.id;

      // Edit customer
      const upd = await adminClient
        .from('customers')
        .update({ street: '42 Industrial Estate' })
        .eq('id', testCustomerId)
        .select()
        .single();
      assert.ok(!upd.error && upd.data.street === '42 Industrial Estate', 'Customer update failed');

      // Create inactive customer
      const c2 = await adminClient
        .from('customers')
        .insert({
          customer_type: 'individual',
          name: `Dormant Client ${testRunId}`,
          phone: '9876500222',
          is_active: false,
        })
        .select()
        .single();
      assert.ok(!c2.error && c2.data?.id, `Create inactive customer failed: ${c2.error?.message}`);
      testInactiveCustId = c2.data.id;

      // Partial case-insensitive search (must return c1, exclude c2 unless include_inactive=true)
      const sActive = await adminClient.rpc('search_customers_for_sale', {
        p_query: `foundry ${testRunId.toUpperCase()}`,
        p_include_inactive: false,
        p_limit: 20,
        p_offset: 0,
      });
      assert.ok(!sActive.error, `search_customers_for_sale failed: ${sActive.error?.message}`);
      assert.equal(sActive.data.customers.length, 1, 'Expected exact match for active company search');
      assert.equal(sActive.data.customers[0].id, testCustomerId);

      const sInactiveExcluded = await adminClient.rpc('search_customers_for_sale', {
        p_query: testRunId,
        p_include_inactive: false,
        p_limit: 20,
        p_offset: 0,
      });
      assert.ok(!sInactiveExcluded.error);
      assert.ok(!sInactiveExcluded.data.customers.some((r) => r.id === testInactiveCustId), 'Inactive customer appeared when excluded');
      return 'Customer CRUD, literal XSS storage & inactive exclusion verified';
    });

    // 3C. Private storage proof upload, invalid mime rejection, signed URL & prepare_customer_proof_export
    await check('Upload synthetic PNG proof, reject forbidden MIME, fetch signed URL & call export RPC', async () => {
      // Minimal valid 1x1 PNG bytes
      const pngBytes = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
        'hex'
      );
      uploadedProofPath = `${testCustomerId}/e2e_proof_${testRunId}.png`;
      const up = await adminClient.storage
        .from('customer-documents')
        .upload(uploadedProofPath, pngBytes, { contentType: 'image/png', upsert: true });
      assert.ok(!up.error, `Proof upload failed: ${up.error?.message}`);

      // Verify SVG/HTML active content upload is rejected by bucket allowed_mime_types
      const badUp = await adminClient.storage
        .from('customer-documents')
        .upload(`${testCustomerId}/xss_${testRunId}.svg`, Buffer.from('<svg></svg>'), { contentType: 'image/svg+xml' });
      assert.ok(badUp.error, 'Bucket unexpectedly accepted image/svg+xml');

      // Record metadata row
      const docIns = await adminClient.from('customer_documents').insert({
        customer_id: testCustomerId,
        document_type: 'other',
        storage_path: uploadedProofPath,
        original_filename: `e2e_proof_${testRunId}.png`,
        mime_type: 'image/png',
        file_size: pngBytes.length,
      });
      assert.ok(!docIns.error, `customer_documents insert failed: ${docIns.error?.message}`);

      // Signed URL retrieval & verification
      const signed = await adminClient.storage.from('customer-documents').createSignedUrl(uploadedProofPath, 120);
      assert.ok(!signed.error && signed.data?.signedUrl, 'Failed creating short-lived signed URL');
      const dl = await fetch(signed.data.signedUrl);
      assert.equal(dl.status, 200, 'Signed URL download failed');

      // Prepare selective export RPC
      const expRes = await adminClient.rpc('prepare_customer_proof_export', {
        p_customer_ids: [testCustomerId],
      });
      assert.ok(!expRes.error && expRes.data?.eligible_count === 1, `prepare_customer_proof_export failed: ${expRes.error?.message}`);
      assert.equal(expRes.data.documents[0].storage_path, uploadedProofPath);
      return 'Private upload, MIME guard, 120s signed URL & export audit RPC verified';
    });

    // 3D. Supplier Purchase V2 (100 cylinders @ Rs 1000, Rs 20000 refundable deposit, Rs 120000 paid)
    await check('Supplier Purchase V2 updates inventory_ledger, supplier_cylinder_deposits & payments atomically', async () => {
      const spRes = await adminClient.rpc('create_supplier_purchase_v2', {
        p_supplier_name: `Synthetic Distributor ${testRunId}`,
        p_purchase_source: 'manual',
        p_invoice_number: `INV-E2E-${testRunId}`,
        p_invoice_date: '2026-11-05',
        p_items: [
          {
            cylinder_type_id: testCylTypeId,
            quantity: 100,
            unit_price: 1000,
            empty_returned_qty: 0,
            empty_unreturned_qty: 100,
            deposit_per_cylinder: 200,
          },
        ],
        p_tax_amount: 0,
        p_additional_charges: 0,
        p_discount_amount: 0,
        p_amount_paid: 120000,
        p_payment_method: 'bank_transfer',
        p_notes: `Controlled purchase ${testRunId}`,
        p_idempotency_key: `SPUR_E2E_${testRunId}`,
      });
      assert.ok(!spRes.error && spRes.data?.success, `create_supplier_purchase_v2 failed: ${spRes.error?.message}`);
      assert.equal(Number(spRes.data.total_amount), 120000);
      assert.equal(Number(spRes.data.deposit_total), 20000);
      testSupPurId = spRes.data.id;

      // Verify idempotency replay returns same purchase without double stock
      const spDup = await adminClient.rpc('create_supplier_purchase_v2', {
        p_supplier_name: `Synthetic Distributor ${testRunId}`,
        p_purchase_source: 'manual',
        p_invoice_number: `INV-E2E-${testRunId}`,
        p_invoice_date: '2026-11-05',
        p_items: [{ cylinder_type_id: testCylTypeId, quantity: 100, unit_price: 1000, empty_returned_qty: 0, empty_unreturned_qty: 100, deposit_per_cylinder: 200 }],
        p_amount_paid: 120000,
        p_idempotency_key: `SPUR_E2E_${testRunId}`,
      });
      assert.ok(!spDup.error && spDup.data?.id === testSupPurId && spDup.data?.deduplicated === true, 'Supplier purchase idempotency failed');

      const depRows = await adminClient
        .from('supplier_cylinder_deposits')
        .select('*')
        .eq('supplier_purchase_id', testSupPurId);
      assert.ok(!depRows.error && depRows.data.length === 1);
      testSupDepositId = depRows.data[0].id;
      assert.equal(depRows.data[0].pending_return_qty, 100);
      assert.equal(Number(depRows.data[0].deposit_paid), 20000);
      return `Purchase ${spRes.data.purchase_code}: 100 full received, ₹20,000 refundable deposit tracked`;
    });

    // 3E. Customer Sale V2 (60 cylinders @ Rs 1200, 60 empties returned, failed rollback + idempotency check)
    await check('Customer Sale V2 + failed negative-stock rollback + duplicate idempotency protection', async () => {
      // First intentionally fail oversell (> 100 full) -> verify zero rows created
      const failSale = await adminClient.rpc('create_sale_transaction_v2', {
        p_customer_id: testCustomerId,
        p_purchase_date: '2026-11-10',
        p_items: [{ cylinder_type_id: testCylTypeId, quantity: 150, unit_price: 1200 }],
        p_payment_amount: 180000,
        p_allow_negative_stock: false,
      });
      assert.ok(failSale.error, 'Oversell beyond warehouse stock was NOT blocked');
      const partialRows = await adminClient
        .from('purchases')
        .select('id')
        .eq('customer_id', testCustomerId);
      assert.equal(partialRows.data.length, 0, 'Failed sale left partial purchases rows');

      // Valid sale of 60 cylinders @ 1200, 60 empty returned
      const okSale = await adminClient.rpc('create_sale_transaction_v2', {
        p_customer_id: testCustomerId,
        p_purchase_date: '2026-11-10',
        p_items: [{ cylinder_type_id: testCylTypeId, quantity: 60, unit_price: 1200 }],
        p_payment_amount: 72000,
        p_payment_method: 'cash',
        p_delivery_status: 'delivered',
        p_empty_return_quantity: 60,
        p_empty_return_type_id: testCylTypeId,
        p_idempotency_key: `SALE_E2E_${testRunId}`,
      });
      assert.ok(!okSale.error && okSale.data?.success, `create_sale_transaction_v2 failed: ${okSale.error?.message}`);
      testSaleId = okSale.data.purchase_id;
      assert.ok(testSaleId, 'Expected created purchase_id from sale transaction');

      // Concurrent duplicate submission with same idempotency_key must only debit stock once
      const [dupA, dupB] = await Promise.all([
        adminClient.rpc('create_sale_transaction_v2', {
          p_customer_id: testCustomerId,
          p_purchase_date: '2026-11-10',
          p_items: [{ cylinder_type_id: testCylTypeId, quantity: 60, unit_price: 1200 }],
          p_payment_amount: 72000,
          p_idempotency_key: `SALE_E2E_${testRunId}`,
        }),
        adminClient.rpc('create_sale_transaction_v2', {
          p_customer_id: testCustomerId,
          p_purchase_date: '2026-11-10',
          p_items: [{ cylinder_type_id: testCylTypeId, quantity: 60, unit_price: 1200 }],
          p_payment_amount: 72000,
          p_idempotency_key: `SALE_E2E_${testRunId}`,
        }),
      ]);
      assert.ok(dupA.data?.deduplicated === true && dupB.data?.deduplicated === true, 'Concurrent duplicate sale submissions not deduplicated');
      return `Sale ${okSale.data.purchase_code}: 60 sold, 60 empties returned, rollback & duplicate guards verified`;
    });

    // 3F. Expenses V2 (Business Opex 5000 + Personal Withdrawal 3000 + Loan Principal 2000)
    await check('Expenses V2 classifies Business Opex, Personal Withdrawal & Loan Principal separately', async () => {
      const e1 = await adminClient.rpc('create_expense_v2', {
        p_title: `Van Diesel ${testRunId}`,
        p_category: 'Fuel',
        p_classification: 'business',
        p_amount: 5000,
        p_expense_date: '2026-11-15',
        p_payment_date: '2026-11-15',
        p_payment_status: 'paid',
        p_amount_paid: 5000,
      });
      assert.ok(!e1.error && e1.data?.success, `Business expense failed: ${e1.error?.message}`);

      const e2 = await adminClient.rpc('create_expense_v2', {
        p_title: `Owner Household ${testRunId}`,
        p_category: 'Household',
        p_classification: 'personal',
        p_amount: 3000,
        p_expense_date: '2026-11-16',
        p_payment_date: '2026-11-16',
        p_payment_status: 'paid',
        p_amount_paid: 3000,
      });
      assert.ok(!e2.error && e2.data?.success, `Personal withdrawal failed: ${e2.error?.message}`);

      const e3 = await adminClient.rpc('create_expense_v2', {
        p_title: `Vehicle Loan Principal ${testRunId}`,
        p_category: 'EMI',
        p_classification: 'business',
        p_amount: 2000,
        p_expense_date: '2026-11-18',
        p_payment_date: '2026-11-18',
        p_payment_status: 'partial',
        p_amount_paid: 1000,
        p_recurrence_type: 'monthly',
        p_is_loan_principal: true,
      });
      assert.ok(!e3.error && e3.data?.success, `Loan principal expense failed: ${e3.error?.message}`);
      return 'Business, Personal & Loan Principal expenses stored cleanly';
    });

    // 3G. Live Financial Report V2 Reconciliation against PostgreSQL
    await check('Live get_financial_report_v2() reconciles Revenue, COGS, GP, Opex, NOP, Withdrawals, Deposits & Valuation', async () => {
      const rep = await adminClient.rpc('get_financial_report_v2', {
        p_start_date: '2026-11-01',
        p_end_date: '2026-11-30',
      });
      assert.ok(!rep.error && rep.data, `get_financial_report_v2 failed: ${rep.error?.message}`);
      const d = rep.data;
      const b = beforeNovReport || {};
      const delta = (k) => Number(d[k] || 0) - Number(b[k] || 0);
      assert.equal(delta('net_sales'), 72000, `Expected net_sales delta 72000, got ${delta('net_sales')}`);
      assert.equal(delta('cost_of_goods_sold'), 60000, `Expected COGS delta 60000, got ${delta('cost_of_goods_sold')}`);
      assert.equal(delta('gross_profit'), 12000, `Expected GP delta 12000, got ${delta('gross_profit')}`);
      assert.equal(delta('operating_expenses'), 5000, `Expected Opex delta 5000 (loan principal excluded), got ${delta('operating_expenses')}`);
      assert.equal(delta('net_operating_profit'), 7000, `Expected NOP delta 7000, got ${delta('net_operating_profit')}`);
      assert.equal(delta('personal_expenses'), 3000, `Expected personal delta 3000, got ${delta('personal_expenses')}`);
      assert.equal(delta('loan_principal_repayments'), 2000, `Expected loan principal delta 2000, got ${delta('loan_principal_repayments')}`);
      assert.equal(delta('supplier_deposits_refundable'), 20000, `Expected refundable deposit delta 20000, got ${delta('supplier_deposits_refundable')}`);
      assert.equal(delta('inventory_valuation'), 40000, `Expected closing inventory valuation delta 40000, got ${delta('inventory_valuation')}`);
      assert.equal(delta('net_cash_movement'), -57000, `Expected net cash delta -57000 (72k in - 129k out), got ${delta('net_cash_movement')}`);
      return 'All 10 live PostgreSQL financial report metrics reconciled to the exact rupee';
    });

    // 3H. Monthly Inventory Carry-Forward + Subsequent Supplier Empty Return & Refund Settlement
    await check('Monthly inventory carry-forward (Nov closing === Dec opening) & supplier deposit refund settlement', async () => {
      const nov = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: '2026-11-01',
        p_end_date: '2026-11-30',
      });
      const dec = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: '2026-12-01',
        p_end_date: '2026-12-31',
      });
      assert.ok(!nov.error && !dec.error, 'Monthly inventory report RPC failed');
      const novRow = nov.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      const decRow = dec.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      assert.equal(novRow.closing_full, 40);
      assert.equal(novRow.closing_empty, 60);
      assert.equal(decRow.opening_full, novRow.closing_full, 'Dec opening full != Nov closing full');
      assert.equal(decRow.opening_empty, novRow.closing_empty, 'Dec opening empty != Nov closing empty');

      // Return 20 empties to supplier & refund Rs 4000 in Dec
      const ret = await adminClient.rpc('record_supplier_empty_return_v2', {
        p_supplier_deposit_id: testSupDepositId,
        p_return_qty: 20,
        p_settlement_type: 'cash_refund',
        p_settlement_amount: 4000,
        p_settlement_date: '2026-12-03',
        p_notes: `Partial empty return ${testRunId}`,
        p_idempotency_key: `SRET_E2E_${testRunId}`,
      });
      assert.ok(!ret.error && ret.data?.success, `record_supplier_empty_return_v2 failed: ${ret.error?.message}`);

      // Verify updated Dec closing empty = 40 & deposit outstanding = 16000
      const decAfter = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: '2026-12-01',
        p_end_date: '2026-12-31',
      });
      const decRowAfter = decAfter.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      assert.equal(decRowAfter.closing_empty, 40, 'Empty stock did not drop to 40 after supplier empty return');

      const depCheck = await adminClient.from('supplier_cylinder_deposits').select('*').eq('id', testSupDepositId).single();
      assert.equal(depCheck.data.pending_return_qty, 80);
      assert.equal(Number(depCheck.data.outstanding_deposit), 16000);
      return 'Carry-forward 40F/60E -> Dec 20 return -> 40E & ₹16,000 remaining deposit verified';
    });

    // 3I. Concurrent stock guard, inventory adjustment & atomic sale cancellation reversal
    await check('Concurrent stock guard, inventory adjustment & atomic sale cancellation reversal', async () => {
      // Currently Dec full stock = 40. Launch two concurrent sales of 25 cylinders each (only 1 can succeed!).
      const [cSale1, cSale2] = await Promise.all([
        adminClient.rpc('create_sale_transaction_v2', {
          p_customer_id: testCustomerId,
          p_purchase_date: '2026-12-04',
          p_items: [{ cylinder_type_id: testCylTypeId, quantity: 25, unit_price: 1200 }],
          p_payment_amount: 30000,
          p_allow_negative_stock: false,
        }),
        adminClient.rpc('create_sale_transaction_v2', {
          p_customer_id: testCustomerId,
          p_purchase_date: '2026-12-04',
          p_items: [{ cylinder_type_id: testCylTypeId, quantity: 25, unit_price: 1200 }],
          p_payment_amount: 30000,
          p_allow_negative_stock: false,
        }),
      ]);
      const successes = [cSale1, cSale2].filter((r) => !r.error && r.data?.success);
      const rejections = [cSale1, cSale2].filter((r) => r.error);
      assert.equal(successes.length, 1, 'Concurrency failed: both 25-unit sales succeeded against 40 stock or both failed');
      assert.equal(rejections.length, 1, 'Concurrent second sale should fail insufficient stock');
      secondSaleId = successes[0].data.purchase_id;

      // Mark 2 damaged cylinders
      const adj1 = await adminClient.rpc('record_inventory_adjustment_v2', {
        p_cylinder_type_id: testCylTypeId,
        p_stock_bucket: 'damaged',
        p_quantity_delta: 2,
        p_adjustment_date: '2026-12-05',
        p_reason: 'Valve leak inspection',
      });
      assert.ok(!adj1.error && adj1.data?.success, `Inventory adjustment failed: ${adj1.error?.message}`);

      // Cancel secondSaleId (25 units) -> stock returns to 40
      const cancelRes = await adminClient.rpc('cancel_sale_transaction_v2', {
        p_purchase_id: secondSaleId,
        p_reason: 'Customer cancelled order in E2E test',
      });
      assert.ok(!cancelRes.error && cancelRes.data?.success, `cancel_sale_transaction_v2 failed: ${cancelRes.error?.message}`);

      const decFinal = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: '2026-12-01',
        p_end_date: '2026-12-31',
      });
      const finalRow = decFinal.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      assert.equal(finalRow.closing_full, 40, 'Full stock did not restore to 40 after sale cancellation');
      assert.equal(finalRow.closing_damaged, 2, 'Damaged count expected 2');
      return 'Concurrent locking (1 pass / 1 oversell blocked), damaged adj (+2) & cancellation stock reversal verified';
    });

    // 3I-b. Physical Cutover Reconciliation (validation, concurrency, P&L preservation & carry-forward)
    await check('Physical cutover reconciliation repairs skewed stock, enforces validation/concurrency & preserves P&L', async () => {
      const cutoverDate = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

      // Invalid short reason & negative stock must be rejected
      const badReason = await adminClient.rpc('reconcile_inventory_cutover_v2', {
        p_cutover_date: cutoverDate,
        p_balances: [{ cylinder_type_id: testCylTypeId, physical_full: 45, physical_empty: 42, physical_damaged: 1 }],
        p_reason: 'bad',
      });
      assert.ok(badReason.error, 'Cutover unexpectedly accepted < 5 char audit reason');

      const badNeg = await adminClient.rpc('reconcile_inventory_cutover_v2', {
        p_cutover_date: cutoverDate,
        p_balances: [{ cylinder_type_id: testCylTypeId, physical_full: -1, physical_empty: 0, physical_damaged: 0 }],
        p_reason: `Valid reason ${testRunId}`,
      });
      assert.ok(badNeg.error, 'Cutover unexpectedly accepted negative physical count');

      const beforeFin = await adminClient.rpc('get_financial_report_v2', {
        p_start_date: `${cutoverDate.slice(0, 7)}-01`,
        p_end_date: '2026-12-31',
      });
      assert.ok(!beforeFin.error && beforeFin.data, 'Pre-cutover financial snapshot failed');

      // Concurrent duplicate cutover submissions on the same date must serialize & apply exactly once
      const [c1, c2] = await Promise.all([
        adminClient.rpc('reconcile_inventory_cutover_v2', {
          p_cutover_date: cutoverDate,
          p_balances: [{ cylinder_type_id: testCylTypeId, physical_full: 45, physical_empty: 42, physical_damaged: 1 }],
          p_reason: `Verified physical stock count ${testRunId}`,
          p_idempotency_key: `CUT_KEY_A_${testRunId}`,
        }),
        adminClient.rpc('reconcile_inventory_cutover_v2', {
          p_cutover_date: cutoverDate,
          p_balances: [{ cylinder_type_id: testCylTypeId, physical_full: 45, physical_empty: 42, physical_damaged: 1 }],
          p_reason: `Concurrent cutover check ${testRunId}`,
          p_idempotency_key: `CUT_KEY_B_${testRunId}`,
        }),
      ]);
      assert.ok(!c1.error && !c2.error, `Concurrent cutover failed: ${c1.error?.message || c2.error?.message}`);
      assert.equal(c1.data.applied_count + c2.data.applied_count, 1, 'Expected exactly 1 concurrent cutover to apply');
      assert.equal(c1.data.deduplicated_count + c2.data.deduplicated_count, 1, 'Expected exactly 1 concurrent cutover to deduplicate');

      // Verify historical COGS & Net Operating Profit remain completely unchanged (no fabricated loss)
      const afterFin = await adminClient.rpc('get_financial_report_v2', {
        p_start_date: `${cutoverDate.slice(0, 7)}-01`,
        p_end_date: '2026-12-31',
      });
      assert.equal(Number(afterFin.data.cogs), Number(beforeFin.data.cogs), 'Cutover altered COGS unexpectedly');
      assert.equal(Number(afterFin.data.net_operating_profit), Number(beforeFin.data.net_operating_profit), 'Cutover altered Net Operating Profit');

      const afterCut = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: `${cutoverDate.slice(0, 7)}-01`,
        p_end_date: '2026-12-31',
      });
      const janNext = await adminClient.rpc('get_monthly_inventory_report', {
        p_start_date: '2027-01-01',
        p_end_date: '2027-01-31',
      });
      const row = afterCut.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      const janRow = janNext.data.items.find((r) => r.cylinder_type_id === testCylTypeId);
      assert.equal(row.closing_full, 45);
      assert.equal(row.closing_empty, 42);
      assert.equal(row.closing_damaged, 1);
      assert.equal(janRow.opening_full, 45);
      assert.equal(janRow.opening_empty, 42);
      assert.equal(janRow.opening_damaged, 1);
      return `Cutover (${cutoverDate}) repaired 45F/42E/1D, blocked bad inputs/concurrent dup, preserved P&L & carried forward to Jan 2027`;
    });

    // 3I-c. Unrestricted Opening Stock Editing (Full/Empty/Damaged, 0 with 18 Sales, Negative Allowed, Carry-Forward & P&L)
    await check('Opening stock freely edits full/empty/damaged (0 & 5 with 18 sales), allows negative balances & updates reports', async () => {
      const openCylRes = await adminClient
        .from('cylinder_types')
        .insert({ name: `E2E-OPEN-${testRunId}`, weight_kg: 4, default_price: 650, is_active: true })
        .select('id')
        .single();
      assert.ok(!openCylRes.error && openCylRes.data?.id, `Create open-test cylinder failed: ${openCylRes.error?.message}`);
      const openCylId = openCylRes.data.id;

      // Seed temporary 30 full to allow a genuine 18-unit sale transaction (tests do not bypass sale stock validation)
      const seedOpen = await adminClient.rpc('update_inventory_opening_balances', {
        p_balances: [{ cylinder_type_id: openCylId, opening_full_quantity: 30, opening_empty_quantity: 0, opening_damaged_quantity: 0 }],
      });
      assert.ok(!seedOpen.error, `Initial opening setup failed: ${seedOpen.error?.message}`);

      const sale18 = await adminClient.rpc('create_sale_transaction_v2', {
        p_customer_id: testCustomerId,
        p_purchase_date: '2026-12-10',
        p_items: [{ cylinder_type_id: openCylId, quantity: 18, unit_price: 650 }],
        p_payment_amount: 11700,
        p_payment_method: 'cash',
        p_delivery_status: 'delivered',
        p_idempotency_key: `OPEN18_${testRunId}`,
      });
      assert.ok(!sale18.error && sale18.data?.success, `18-unit sale setup failed: ${sale18.error?.message}`);

      const finBaseline = await adminClient.rpc('get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      assert.ok(!finBaseline.error && finBaseline.data);

      // 1. Reduce opening stock all the way down to 0 despite 18 recorded sales
      const updZero = await adminClient.rpc('update_inventory_opening_balances', {
        p_balances: [{ cylinder_type_id: openCylId, opening_full_quantity: 0, opening_empty_quantity: 0, opening_damaged_quantity: 0 }],
      });
      assert.ok(!updZero.error, `Opening stock = 0 rejected despite requirement: ${updZero.error?.message}`);

      const repZero = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      const rowZero = repZero.data.items.find((r) => r.cylinder_type_id === openCylId);
      assert.equal(rowZero.opening_full, 0);
      assert.equal(rowZero.full_sold, 18);
      assert.equal(rowZero.closing_full, -18);

      // 2. Repeatedly edit to 5 full / 4 empty / 2 damaged -> closing_full must be -13, empty 4, damaged 2
      const updFive = await adminClient.rpc('update_inventory_opening_balances', {
        p_balances: [{ cylinder_type_id: openCylId, opening_full_quantity: 5, opening_empty_quantity: 4, opening_damaged_quantity: 2 }],
      });
      assert.ok(!updFive.error, `Opening stock = 5 rejected: ${updFive.error?.message}`);

      const repFive = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      const janFive = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2027-01-01', p_end_date: '2027-01-31' });
      const rowFive = repFive.data.items.find((r) => r.cylinder_type_id === openCylId);
      const janRowFive = janFive.data.items.find((r) => r.cylinder_type_id === openCylId);
      assert.equal(rowFive.opening_full, 5);
      assert.equal(rowFive.opening_empty, 4);
      assert.equal(rowFive.opening_damaged, 2);
      assert.equal(rowFive.closing_full, -13);
      assert.equal(rowFive.closing_empty, 4);
      assert.equal(rowFive.closing_damaged, 2);
      assert.equal(janRowFive.opening_full, -13);
      assert.equal(janRowFive.opening_empty, 4);
      assert.equal(janRowFive.opening_damaged, 2);

      // 3. Increase to 25, then decrease back to 0 cleanly; verify historical sales & financial report remain untouched
      const updUp = await adminClient.rpc('update_inventory_opening_balances', {
        p_balances: [{ cylinder_type_id: openCylId, opening_full_quantity: 25, opening_empty_quantity: 1, opening_damaged_quantity: 0 }],
      });
      assert.ok(!updUp.error);
      const repUp = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      assert.equal(repUp.data.items.find((r) => r.cylinder_type_id === openCylId).closing_full, 7);

      const updBackDown = await adminClient.rpc('update_inventory_opening_balances', {
        p_balances: [{ cylinder_type_id: openCylId, opening_full_quantity: 0 }],
      });
      assert.ok(!updBackDown.error);
      const repBackDown = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      const rowBackDown = repBackDown.data.items.find((r) => r.cylinder_type_id === openCylId);
      assert.equal(rowBackDown.closing_full, -18);
      // Verify omitted empty/damaged fields were preserved safely (1E, 0D) rather than accidentally wiped
      assert.equal(rowBackDown.opening_empty, 1);

      const finAfter = await adminClient.rpc('get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
      assert.equal(Number(finAfter.data.net_sales), Number(finBaseline.data.net_sales), 'Opening stock edit altered net sales');
      assert.equal(Number(finAfter.data.cogs), Number(finBaseline.data.cogs), 'Opening stock edit altered COGS');
      assert.equal(Number(finAfter.data.net_operating_profit), Number(finBaseline.data.net_operating_profit), 'Opening stock edit altered NOP');

      const saleStillExists = await adminClient.from('purchases').select('id').eq('id', sale18.data.purchase_id).single();
      assert.ok(!saleStillExists.error && saleStillExists.data?.id === sale18.data.purchase_id, 'Historical 18-unit sale altered/deleted');

      const auditRows = await adminClient.from('audit_logs').select('metadata').eq('action', 'opening_stock_updated').order('created_at', { ascending: false }).limit(10);
      assert.ok(!auditRows.error && auditRows.data.some((a) => a.metadata?.cylinder_type_id === openCylId), 'Missing opening_stock_updated audit log');
      return 'Opening stock 0 & 5 with 18 sales (-18 / -13), empty/damaged edits, repeat inc/dec, Jan 2027 carry-forward & P&L consistency verified';
    });

    // 3J. Audit Log Immutability Verification
    await check('Audit logs are immutable even for authenticated admins (UPDATE/DELETE blocked)', async () => {
      const logs = await adminClient.from('audit_logs').select('id').limit(1);
      assert.ok(!logs.error && logs.data.length > 0, 'Expected audit_logs entries');
      const targetId = logs.data[0].id;

      const upd = await adminClient.from('audit_logs').update({ action: 'tampered' }).eq('id', targetId).select();
      assert.ok(upd.error || (upd.data && upd.data.length === 0), 'Admin unexpectedly modified audit_logs');

      const del = await adminClient.from('audit_logs').delete().eq('id', targetId).select();
      assert.ok(del.error || (del.data && del.data.length === 0), 'Admin unexpectedly deleted audit_logs');
      return 'Audit log immutability verified against admin tampering';
    });

    // 3K. Persistent Server-Side Rate Limiting Verification
    await check('Persistent DB rate limiter enforces customer_proof_export threshold (21st call returns RATE_LIMIT_EXCEEDED)', async () => {
      let blockedErr = null;
      // 1 call was already made in 3C; up to 21 total calls triggers RATE_LIMIT_EXCEEDED
      for (let i = 0; i < 21; i += 1) {
        const r = await adminClient.rpc('prepare_customer_proof_export', { p_customer_ids: [testCustomerId] });
        if (r.error && r.error.message.includes('RATE_LIMIT_EXCEEDED')) {
          blockedErr = r.error.message;
          break;
        }
        assert.ok(!r.error, `Unexpected export error before rate limit at call #${i + 2}: ${r.error?.message}`);
      }
      assert.ok(blockedErr && blockedErr.includes('RATE_LIMIT_EXCEEDED'), 'Rate limiter failed to enforce threshold at 20 requests/300s');
      return `Enforced cleanly: ${blockedErr}`;
    });

    await adminClient.auth.signOut();
  }
}

console.log('================================================================');
console.log(`STAGING DB INTEGRATION: ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);
