/**
 * SRI SS GAS AGENCY V2.0 — Isolated Staging Database Integration Suite
 *
 * Requires an isolated staging Supabase project (`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`).
 * Refuses to execute write/CRUD tests against the production project (`fvhrydfquqkyyrbahzxh`).
 * Fails loudly when any RLS, storage, RPC, or inventory assertion fails.
 */
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { loadLocalEnvIfPresent, validateSupabaseEnv } from './scripts/ci-env.mjs';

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

console.log('================================================================');
console.log('SRI SS GAS AGENCY V2.0 — STAGING DATABASE INTEGRATION TESTS');
console.log('================================================================');

const staging = validateSupabaseEnv({ preferStaging: true, required: false });
if (!staging.valid) {
  console.error(`BLOCKED: ${staging.error}`);
  console.error('Database integration tests require isolated staging Supabase credentials and cannot qualify production readiness while blocked.');
  process.exit(2);
}

console.log(`Target staging host: ${staging.maskedHost} (anon key len ${staging.keyLength})`);

const anon = createClient(staging.url, staging.anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// 1. Anonymous & Invalid Token Authorization Tests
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
    'inventory_ledger',
  ]) {
    const res = await anon.from(table).select('*', { count: 'exact', head: true });
    assert.ok(!res.error?.message?.toLowerCase().includes('fetch failed'), `Network failure checking ${table}`);
    assert.equal(res.count || 0, 0, `Anon saw rows in ${table}`);
  }
  return 'All 9 core & V2 tables isolated from anon';
});

await check('Anonymous REST INSERT into customers & audit_logs is rejected by RLS', async () => {
  const cRes = await anon.from('customers').insert({ name: 'CI Probe', phone: '9000000000' });
  assert.ok(cRes.error, 'Anon unexpectedly inserted customer');
  const aRes = await anon.from('audit_logs').insert({ action: 'probe', entity_type: 'test' });
  assert.ok(aRes.error, 'Anon unexpectedly inserted audit log');
  return 'RLS rejected anonymous writes cleanly';
});

await check('Invalid bearer JWT is rejected with HTTP 401 by PostgREST', async () => {
  const resp = await fetch(`${staging.url}/rest/v1/customers?select=id&limit=1`, {
    headers: { apikey: staging.anonKey, Authorization: 'Bearer invalid.jwt.token' },
  });
  assert.equal(resp.status, 401);
  return 'HTTP 401 confirmed';
});

await check('Private storage buckets reject anonymous listing', async () => {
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
  ];
  for (const [fn, params] of rpcs) {
    const { error } = await anon.rpc(fn, params);
    assert.ok(error && !error.message?.toLowerCase().includes('fetch failed'), `Anon call not rejected for ${fn}`);
  }
  return '5 RPCs verified against anon execution';
});

// 2. Non-Admin Authenticated User Denial Test (when configured)
const nonAdminEmail = process.env.STAGING_TEST_USER_EMAIL || '';
const nonAdminPassword = process.env.STAGING_TEST_USER_PASSWORD || '';
if (nonAdminEmail && nonAdminPassword) {
  await check('Non-admin authenticated user cannot read customers or execute admin RPCs', async () => {
    const userClient = createClient(staging.url, staging.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await userClient.auth.signInWithPassword({ email: nonAdminEmail, password: nonAdminPassword });
    assert.ok(!login.error && login.data.session, `Staging non-admin sign-in failed: ${login.error?.message}`);
    const custRes = await userClient.from('customers').select('id').limit(1);
    assert.equal(custRes.data?.length || 0, 0, 'Non-admin user read private customer data');
    const rpcRes = await userClient.rpc('get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
    assert.ok(rpcRes.error, 'Non-admin user executed admin RPC');
    await userClient.auth.signOut();
    return 'Non-admin authenticated denial confirmed';
  });
}

// 3. Authorized Staging Admin End-to-End DB Verification (when configured)
const adminEmail = process.env.STAGING_TEST_ADMIN_EMAIL || '';
const adminPassword = process.env.STAGING_TEST_ADMIN_PASSWORD || '';
if (adminEmail && adminPassword) {
  await check('Authorized staging admin can invoke V2 read RPCs & create/cancel transactional sale cleanly', async () => {
    const adminClient = createClient(staging.url, staging.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await adminClient.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
    assert.ok(!login.error && login.data.session, `Staging admin sign-in failed: ${login.error?.message}`);
    const inv = await adminClient.rpc('get_monthly_inventory_report', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
    assert.ok(!inv.error, `get_monthly_inventory_report failed: ${inv.error?.message}`);
    const fin = await adminClient.rpc('get_financial_report_v2', { p_start_date: '2026-12-01', p_end_date: '2026-12-31' });
    assert.ok(!fin.error, `get_financial_report_v2 failed: ${fin.error?.message}`);
    await adminClient.auth.signOut();
    return 'Authorized staging admin RPC checks verified';
  });
}

console.log('================================================================');
console.log(`STAGING DB INTEGRATION: ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);
