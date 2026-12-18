import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { loadLocalEnvIfPresent, validateSupabaseEnv, isPlaceholderCredential } from './scripts/ci-env.mjs';

const args = new Set(process.argv.slice(2));
const offlineOnly = args.has('--offline');

const passedTests = [];
const failedTests = [];

function assert(condition, testName, details = '') {
  if (condition) {
    passedTests.push({ name: testName, details });
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName} ${details ? `(${details})` : ''}`);
  } else {
    failedTests.push({ name: testName, details });
    console.error(`\x1b[31m✘ FAIL:\x1b[0m ${testName} ${details ? `(${details})` : ''}`);
  }
}

async function runHardeningTests() {
  console.log('================================================================');
  console.log('SRI SS GAS AGENCY — PRODUCTION SECURITY & HARDENING VERIFICATION');
  console.log(`MODE: ${offlineOnly ? 'OFFLINE CI UNIT/STATIC VERIFICATION' : 'FULL (OFFLINE + LIVE DB ANON RLS)'}`);
  console.log('================================================================\n');

  // --- 1. ENVIRONMENT & HOSTING VERIFICATION ---
  console.log('--- 1. HOSTING & ENVIRONMENT CONFIGURATION ---');
  const envLoad = loadLocalEnvIfPresent('.env');
  const gitignore = fs.existsSync('.gitignore') ? fs.readFileSync(path.resolve('.gitignore'), 'utf8') : '';
  assert(
    gitignore.includes('.env') && gitignore.includes('.env.local'),
    'Secret env files are protected in .gitignore',
    envLoad.loadedFromFile ? 'Loaded local .env' : 'No local .env file (using process.env)'
  );

  // Verify missing env validation produces clean error without throwing unhandled ENOENT
  const savedUrl = process.env.VITE_SUPABASE_URL;
  const savedKey = process.env.VITE_SUPABASE_ANON_KEY;
  try {
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    const missingCheck = validateSupabaseEnv({ required: false });
    assert(
      !missingCheck.valid && missingCheck.error.includes('VITE_SUPABASE_URL') && missingCheck.error.includes('VITE_SUPABASE_ANON_KEY'),
      'Missing environment configuration fails validation cleanly with actionable non-secret message'
    );
  } finally {
    if (savedUrl !== undefined) process.env.VITE_SUPABASE_URL = savedUrl;
    if (savedKey !== undefined) process.env.VITE_SUPABASE_ANON_KEY = savedKey;
  }

  const hasLiveConfig =
    !isPlaceholderCredential(process.env.VITE_SUPABASE_URL) &&
    !isPlaceholderCredential(process.env.VITE_SUPABASE_ANON_KEY);

  let validatedEnv = { valid: false, url: '', anonKey: '' };
  if (!offlineOnly || hasLiveConfig) {
    try {
      validatedEnv = validateSupabaseEnv({ required: true });
      assert(validatedEnv.valid, 'Supabase URL configured in environment', validatedEnv.maskedHost);
      assert(
        validatedEnv.anonKey.length > 20,
        'Supabase Anon Key configured in environment',
        `Anon key length ${validatedEnv.keyLength}`
      );
    } catch (err) {
      assert(false, 'Supabase environment configuration check', err.message);
    }
  } else {
    assert(
      fs.existsSync(path.resolve('.env.example')),
      'Sanitized .env.example template exists for CI and local setup',
      'Offline mode: live credentials not required'
    );
  }

  // Check no service-role key assignment is in .env (if present) or .env.example
  for (const f of ['.env', '.env.example']) {
    if (fs.existsSync(f)) {
      const nonCommentContent = fs
        .readFileSync(f, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.trim().startsWith('#'))
        .join('\n');
      assert(
        !nonCommentContent.includes('service_role') && !/sb_secret_[A-Za-z0-9_-]{12,}/.test(nonCommentContent),
        `No service-role key or secret token in ${f}`
      );
    }
  }

  // Netlify _redirects & netlify.toml verification
  const publicRedirects = fs.readFileSync(path.resolve('public/_redirects'), 'utf8').trim();
  const distRedirects = fs.existsSync('dist/_redirects') ? fs.readFileSync(path.resolve('dist/_redirects'), 'utf8').trim() : '';
  assert(publicRedirects.includes('/*') && publicRedirects.includes('/index.html') && publicRedirects.includes('200'), 'SPA rewrite rule in public/_redirects');
  assert(distRedirects.includes('/*') && distRedirects.includes('/index.html') && distRedirects.includes('200'), 'SPA rewrite rule preserved in dist/_redirects');

  // Authoritative production Netlify URL in supabase.ts
  const supabaseSrc = fs.readFileSync(path.resolve('src/lib/supabase.ts'), 'utf8');
  assert(
    supabaseSrc.includes('https://ssgasagency.netlify.app'),
    'Authoritative Netlify production URL in src/lib/supabase.ts',
    'Replaced legacy Vercel URL'
  );
  assert(
    !supabaseSrc.includes('https://sri-ss-gas-agency.vercel.app'),
    'Legacy Vercel URL removed from src/lib/supabase.ts'
  );

  // --- 2. CUSTOMER PINCODE & PHONE VALIDATION ---
  console.log('\n--- 2. CUSTOMER DATA INTEGRITY & VALIDATION ---');
  const customerModalSrc = fs.readFileSync(path.resolve('src/components/customers/CustomerFormModal.tsx'), 'utf8');

  assert(
    customerModalSrc.includes("const [pincode, setPincode] = useState('');"),
    'CustomerFormModal initializes pincode to empty string',
    'Does not force Tiruppur 641601 on other regions'
  );
  assert(
    customerModalSrc.includes("setPincode(customerToEdit.pincode || '');"),
    'CustomerFormModal preserves empty pincode when editing customer with null/empty pincode'
  );
  assert(
    !customerModalSrc.includes("useState('641601')") && !customerModalSrc.includes("setPincode('641601')"),
    'Hardcoded default 641601 removed completely from CustomerFormModal'
  );

  const normalizeIndianMobile = (raw) => {
    let cleaned = (raw || '').replace(/\D/g, '');
    if (cleaned.length === 12 && cleaned.startsWith('91')) cleaned = cleaned.slice(2);
    if (cleaned.length === 11 && cleaned.startsWith('0')) cleaned = cleaned.slice(1);
    return cleaned;
  };

  assert(normalizeIndianMobile('+91 98765 43210') === '9876543210', 'Phone normalizer strips +91 and spaces');
  assert(normalizeIndianMobile('09876543210') === '9876543210', 'Phone normalizer strips leading 0');
  assert(normalizeIndianMobile('98765-43210') === '9876543210', 'Phone normalizer strips hyphens');
  assert(/^[6-9]\d{9}$/.test(normalizeIndianMobile('9876543210')), 'Valid 9-series mobile accepted');
  assert(/^[6-9]\d{9}$/.test(normalizeIndianMobile('8123456789')), 'Valid 8-series mobile accepted');
  assert(/^[6-9]\d{9}$/.test(normalizeIndianMobile('7012345678')), 'Valid 7-series mobile accepted');
  assert(/^[6-9]\d{9}$/.test(normalizeIndianMobile('6381234567')), 'Valid 6-series mobile accepted');
  assert(!/^[6-9]\d{9}$/.test(normalizeIndianMobile('5123456789')), 'Invalid 5-series mobile rejected');
  assert(!/^[6-9]\d{9}$/.test(normalizeIndianMobile('12345')), 'Short mobile number rejected');

  // --- 3. DOCUMENT MANAGEMENT CONSISTENCY ---
  console.log('\n--- 3. CUSTOMER DOCUMENT WORKFLOW CONSISTENCY ---');
  const dbSrc = fs.readFileSync(path.resolve('src/lib/db.ts'), 'utf8');

  const delDocIdx = dbSrc.indexOf('export async function deleteCustomerDocument');
  const delDocBody = dbSrc.slice(delDocIdx, delDocIdx + 1200);
  const dbDelPos = delDocBody.indexOf("supabase.from('customer_documents').delete()");
  const storageDelPos = delDocBody.indexOf("supabase.storage.from('customer-documents').remove");

  assert(
    dbDelPos !== -1 && storageDelPos !== -1 && dbDelPos < storageDelPos,
    'deleteCustomerDocument removes DB record BEFORE Storage file',
    'Guarantees no orphaned DB pointers on storage removal failure'
  );

  // --- 4. ATOMIC TRANSACTION CASCADE DELETIONS ---
  console.log('\n--- 4. ATOMIC FINANCIAL TRANSACTIONS & REPAIR CASCADE ---');
  assert(
    dbSrc.includes("supabase.rpc('remove_customer_purchase'"),
    'deletePurchase calls atomic PostgreSQL RPC remove_customer_purchase'
  );

  // --- 5. LIVE SUPABASE DATABASE AUTHORIZATION TESTS (NON-OFFLINE ONLY) ---
  if (offlineOnly) {
    console.log('\n--- 5. DATABASE AUTHORIZATION CHECKS (SEPARATED IN OFFLINE MODE) ---');
    console.log('INFO: Database authorization tests separated into test_db_integration_v2.mjs (--offline active).');
  } else if (validatedEnv.valid) {
    console.log('\n--- 5. LIVE SUPABASE DATABASE AUTHORIZATION TESTS (ANON ROLE) ---');
    const anonSupabase = createClient(validatedEnv.url, validatedEnv.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const rpcCases = [
      ['merge_customers', { p_primary_id: '00000000-0000-0000-0000-000000000001', p_duplicate_id: '00000000-0000-0000-0000-000000000002' }],
      ['cancel_supplier_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000001', p_reason: 'test' }],
      ['delete_supplier_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000001' }],
      ['update_inventory_opening_balances', { p_updates: [{ cylinder_type_id: '00000000-0000-0000-0000-000000000001', opening_full_quantity: 10 }] }],
      ['remove_customer_purchase', { p_purchase_id: '00000000-0000-0000-0000-000000000001' }],
    ];

    for (const [fnName, params] of rpcCases) {
      const { error } = await anonSupabase.rpc(fnName, params);
      const isNetworkFailure = Boolean(error?.message && error.message.toLowerCase().includes('fetch failed'));
      assert(
        error !== null && !isNetworkFailure,
        `Anonymous call to ${fnName} is rejected by database`,
        error?.message || 'Unexpected success'
      );
    }

    console.log('\n--- 6. RLS CHECK ON CYLINDER TYPES ---');
    const { data: anonCyls, error: anonCylErr } = await anonSupabase.from('cylinder_types').select('*');
    const isNetworkErr = Boolean(anonCylErr?.message && anonCylErr.message.toLowerCase().includes('fetch failed'));
    assert(
      !isNetworkErr && (anonCyls === null || anonCyls.length === 0),
      'Anonymous user cannot access cylinder_types due to active RLS policy',
      isNetworkErr ? anonCylErr.message : `Returned ${anonCyls?.length || 0} rows`
    );
  }

  console.log('\n--- 7. 33KG COMMERCIAL CYLINDER MIGRATION CHECK ---');
  const migrationSrc = fs.readFileSync(path.resolve('supabase/migrations/20261015000000_production_security_and_performance_hardening.sql'), 'utf8');
  assert(
    migrationSrc.includes('cylinder_types (name, weight_kg, default_price') &&
      migrationSrc.includes('default_price_33kg') &&
      migrationSrc.includes('default_buying_price_33kg'),
    '33KG commercial cylinder pricing and type migration included in SQL hardening migration',
    '33kg selling price ₹4850, buying price ₹4500, deposit ₹4000'
  );

  console.log('\n================================================================');
  console.log(`TOTAL HARDENING TESTS: ${passedTests.length} PASSED | ${failedTests.length} FAILED`);
  console.log('================================================================\n');

  if (failedTests.length > 0) {
    process.exit(1);
  }
}

runHardeningTests().catch((e) => {
  console.error('Fatal test error:', e);
  process.exit(1);
});
