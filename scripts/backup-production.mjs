/**
 * SRI SS GAS AGENCY V2.0 — Logical Database, Auth & Private Storage Backup + Restore Tool
 *
 * Exports verified JSON snapshots of all 28 business/audit tables, sanitized Auth
 * configuration snapshot, and private storage objects (`customer-documents`,
 * `supplier-bills`, `expense-receipts`) outside the repository/Git tree, recording
 * exact counts and SHA-256 checksums for integrity & restore verification.
 *
 * Usage:
 *   node scripts/backup-production.mjs                      (backup via admin sign-in env)
 *   node scripts/backup-production.mjs --verify <dir>       (verify SHA-256 checksums)
 *   node scripts/backup-production.mjs --restore <dir>      (verify + restore into ISOLATED staging DB)
 *
 * Environment variables (provided via runtime shell, never logged):
 *   Backup:
 *     BACKUP_SUPABASE_URL / VITE_SUPABASE_URL
 *     BACKUP_SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY
 *     BACKUP_ADMIN_EMAIL & BACKUP_ADMIN_PASSWORD
 *     BACKUP_OUT_DIR (optional; defaults to %LOCALAPPDATA%/SriSSGasAgency/backups)
 *   Restore (isolated non-production only; blocks production project ref fvhrydfquqkyyrbahzxh):
 *     RESTORE_SUPABASE_URL
 *     RESTORE_SERVICE_ROLE_KEY
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { loadLocalEnvIfPresent } from './ci-env.mjs';

loadLocalEnvIfPresent('.env');

const PRODUCTION_PROJECT_REF = 'fvhrydfquqkyyrbahzxh';

// Strict topological parent-first order for foreign-key safe restoration
const TABLES = [
  'admin_users',
  'admin_config',
  'agency_settings',
  'cylinder_types',
  'inventory_opening_balances',
  'customers',
  'customer_documents',
  'customer_notes',
  'customer_followups',
  'cylinders',
  'purchases',
  'purchase_items',
  'payments',
  'deposits',
  'deliveries',
  'delivery_items',
  'cylinder_movements',
  'supplier_companies',
  'supplier_purchases',
  'supplier_purchase_items',
  'supplier_payments',
  'bill_extractions',
  'audit_logs',
  'inventory_ledger',
  'supplier_cylinder_deposits',
  'supplier_deposit_settlements',
  'expenses',
  'expense_payments',
];

const GENERATED_COLUMNS = {
  supplier_cylinder_deposits: ['outstanding_deposit'],
};

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function resolveSafeBackupRoot() {
  const repoRoot = path.resolve('.');
  const requested = process.env.BACKUP_OUT_DIR ? path.resolve(process.env.BACKUP_OUT_DIR) : null;
  const fallbackBase = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'SriSSGasAgency', 'backups')
    : path.join(os.homedir(), '.sri-ss-gas-backups');

  const chosen = requested || fallbackBase;
  if (chosen.startsWith(repoRoot) && !chosen.startsWith(path.join(repoRoot, 'scratch'))) {
    throw new Error(`Refusing to write backups inside tracked repository path: ${chosen}`);
  }
  return chosen;
}

async function fetchAllRows(client, tableName) {
  const rows = [];
  const pageSize = 1000;
  let offset = 0;

  while (true) {
    const { data, error } = await client
      .from(tableName)
      .select('*')
      .range(offset, offset + pageSize - 1);

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return { exists: false, rows: [] };
      }
      throw new Error(`Table ${tableName} export failed: ${error.message}`);
    }

    const batch = data || [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return { exists: true, rows };
}

function verifyManifest(dirPath) {
  const resolved = path.resolve(dirPath);
  const manifestPath = path.join(resolved, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json at ${resolved}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  let verifiedFiles = 0;

  for (const [relFile, expectedHash] of Object.entries(manifest.checksums || {})) {
    const fullPath = path.join(resolved, relFile);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing backup file referenced by manifest: ${relFile}`);
    }
    const actualHash = sha256(fs.readFileSync(fullPath));
    if (actualHash !== expectedHash) {
      throw new Error(`Checksum mismatch on ${relFile}`);
    }
    verifiedFiles += 1;
  }

  console.log(`PASS: Verified ${verifiedFiles} backup file checksums in ${resolved}`);
  return manifest;
}

async function runRestore(backupDir) {
  const resolved = path.resolve(backupDir);
  const manifest = verifyManifest(resolved);

  const restoreUrl = (process.env.RESTORE_SUPABASE_URL || '').trim();
  const restoreServiceKey = (process.env.RESTORE_SERVICE_ROLE_KEY || '').trim();

  if (!restoreUrl || !restoreServiceKey) {
    console.error('BLOCKED: --restore requires RESTORE_SUPABASE_URL and RESTORE_SERVICE_ROLE_KEY.');
    process.exit(2);
  }
  if (restoreUrl.includes(PRODUCTION_PROJECT_REF)) {
    console.error('REFUSED: Refusing to execute --restore against production Supabase project.');
    process.exit(1);
  }

  const adminClient = createClient(restoreUrl, restoreServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Wipe all rows safely using generic non-null column filters for primary key variants (id vs user_id)
  for (const table of [...TABLES].reverse()) {
    if (!(table in (manifest.counts || {}))) continue;
    const pkCol = table === 'admin_users' ? 'user_id' : 'id';
    const filterVal = table === 'admin_config' ? -1 : '00000000-0000-0000-0000-000000000000';
    const { error } = await adminClient.from(table).delete().neq(pkCol, filterVal);
    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      throw new Error(`Clean step failed on ${table}: ${error.message}`);
    }
  }

  // Insert tables in parent-first topological order
  const restoredCounts = {};
  for (const table of TABLES) {
    if (!(table in (manifest.counts || {}))) continue;
    const jsonPath = path.join(resolved, 'tables', `${table}.json`);
    const rows = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const generated = new Set(GENERATED_COLUMNS[table] || []);
    const sanitizedRows = rows.map((row) => {
      if (generated.size === 0) return row;
      const copy = { ...row };
      for (const col of generated) delete copy[col];
      return copy;
    });

    if (sanitizedRows.length > 0) {
      const conflictCol = table === 'admin_users' ? 'user_id' : 'id';
      for (let i = 0; i < sanitizedRows.length; i += 200) {
        const chunk = sanitizedRows.slice(i, i + 200);
        const { error } = await adminClient.from(table).upsert(chunk, { onConflict: conflictCol });
        if (error) {
          throw new Error(`Restore insert failed on ${table}: ${error.message}`);
        }
      }
    }

    const { count, error: countErr } = await adminClient
      .from(table)
      .select('*', { count: 'exact', head: true });
    if (countErr) {
      throw new Error(`Post-restore count check failed on ${table}: ${countErr.message}`);
    }
    restoredCounts[table] = count ?? 0;
    if (restoredCounts[table] !== manifest.counts[table]) {
      throw new Error(
        `Row count parity mismatch on ${table}: expected ${manifest.counts[table]}, got ${restoredCounts[table]}`
      );
    }
  }

  // Restore private storage objects and verify signed-URL download & SHA-256 parity
  const storageObjects = manifest.storage_objects || [];
  let restoredFiles = 0;
  for (const obj of storageObjects) {
    const absFile = path.join(resolved, obj.backup_rel_path);
    const buf = fs.readFileSync(absFile);
    const { error: upErr } = await adminClient.storage
      .from(obj.bucket)
      .upload(obj.storage_path, buf, { upsert: true, contentType: obj.mime_type || 'application/octet-stream' });
    if (upErr) {
      throw new Error(`Storage restore failed for ${obj.bucket}/${obj.storage_path}: ${upErr.message}`);
    }

    const signed = await adminClient.storage.from(obj.bucket).createSignedUrl(obj.storage_path, 60);
    if (signed.error || !signed.data?.signedUrl) {
      throw new Error(`Post-restore signed URL failed for ${obj.bucket}/${obj.storage_path}`);
    }
    const resp = await fetch(signed.data.signedUrl);
    if (!resp.ok) {
      throw new Error(`Post-restore document fetch HTTP ${resp.status} for ${obj.bucket}/${obj.storage_path}`);
    }
    const downloadedHash = sha256(Buffer.from(await resp.arrayBuffer()));
    if (downloadedHash !== manifest.checksums[obj.backup_rel_path]) {
      throw new Error(`Post-restore binary SHA-256 mismatch for ${obj.bucket}/${obj.storage_path}`);
    }
    restoredFiles += 1;
  }

  console.log(`RESTORE_PARITY_VERIFIED=${Object.keys(restoredCounts).length}/${Object.keys(manifest.counts || {}).length}_TABLES`);
  console.log(`RESTORE_STORAGE_VERIFIED=${restoredFiles}/${storageObjects.length}`);
}

const verifyIdx = process.argv.indexOf('--verify');
if (verifyIdx !== -1) {
  const targetDir = process.argv[verifyIdx + 1];
  if (!targetDir) {
    console.error('Usage: node scripts/backup-production.mjs --verify <backup-directory>');
    process.exit(1);
  }
  verifyManifest(targetDir);
  process.exit(0);
}

const restoreIdx = process.argv.indexOf('--restore');
if (restoreIdx !== -1) {
  const targetDir = process.argv[restoreIdx + 1];
  if (!targetDir) {
    console.error('Usage: node scripts/backup-production.mjs --restore <backup-directory>');
    process.exit(1);
  }
  await runRestore(targetDir);
  process.exit(0);
}

const supabaseUrl = (process.env.BACKUP_SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.BACKUP_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
const adminEmail = (process.env.BACKUP_ADMIN_EMAIL || '').trim();
const adminPassword = process.env.BACKUP_ADMIN_PASSWORD || '';

if (!supabaseUrl || !supabaseAnonKey || !adminEmail || !adminPassword) {
  console.error(
    'BLOCKED: Backup requires BACKUP_SUPABASE_URL/VITE_SUPABASE_URL, BACKUP_SUPABASE_ANON_KEY/VITE_SUPABASE_ANON_KEY, BACKUP_ADMIN_EMAIL, and BACKUP_ADMIN_PASSWORD.'
  );
  process.exit(2);
}

const client = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const login = await client.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
if (login.error || !login.data.session) {
  console.error(`FAIL: Admin authentication failed: ${login.error?.message || 'no session'}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(resolveSafeBackupRoot(), `backup-${stamp}`);
const tablesDir = path.join(outDir, 'tables');
fs.mkdirSync(tablesDir, { recursive: true });

const counts = {};
const checksums = {};
const missingTables = [];
const exportedTableData = {};

for (const table of TABLES) {
  const res = await fetchAllRows(client, table);
  if (!res.exists) {
    missingTables.push(table);
    continue;
  }
  counts[table] = res.rows.length;
  exportedTableData[table] = res.rows;
  const relPath = path.join('tables', `${table}.json`).replace(/\\/g, '/');
  const serialized = JSON.stringify(res.rows, null, 2);
  fs.writeFileSync(path.join(outDir, relPath), serialized, 'utf8');
  checksums[relPath] = sha256(serialized);
}

// Sanitized Authentication configuration & admin roster coverage (never stores passwords/secrets)
let authSettings = null;
try {
  const settingsResp = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: supabaseAnonKey },
  });
  if (settingsResp.ok) {
    authSettings = await settingsResp.json();
  }
} catch {
  authSettings = null;
}

const mfaFactorsResp = await client.auth.mfa.listFactors().catch(() => ({ data: null }));
const authSnapshot = {
  captured_at: new Date().toISOString(),
  auth_settings: authSettings,
  admin_users_count: (exportedTableData.admin_users || []).length,
  admin_config_count: (exportedTableData.admin_config || []).length,
  backup_actor_verified_mfa_factors: (mfaFactorsResp?.data?.totp || []).filter((f) => f.status === 'verified').length,
};
const authSnapRel = 'auth_snapshot.json';
const authSnapSerialized = JSON.stringify(authSnapshot, null, 2);
fs.writeFileSync(path.join(outDir, authSnapRel), authSnapSerialized, 'utf8');
checksums[authSnapRel] = sha256(authSnapSerialized);

// Export private storage objects from all 3 buckets via short-lived 60s signed URLs
const storageRefs = [];
for (const doc of exportedTableData.customer_documents || []) {
  if (doc.storage_path) {
    storageRefs.push({
      id: doc.id,
      bucket: 'customer-documents',
      storage_path: doc.storage_path,
      mime_type: doc.mime_type || 'application/octet-stream',
    });
  }
}
for (const sp of exportedTableData.supplier_purchases || []) {
  if (sp.bill_storage_path) {
    storageRefs.push({
      id: sp.id,
      bucket: 'supplier-bills',
      storage_path: sp.bill_storage_path,
      mime_type: 'application/pdf',
    });
  }
}
for (const exp of exportedTableData.expenses || []) {
  if (exp.receipt_storage_path) {
    storageRefs.push({
      id: exp.id,
      bucket: 'expense-receipts',
      storage_path: exp.receipt_storage_path,
      mime_type: 'application/pdf',
    });
  }
}

const storageReport = { total_records: storageRefs.length, downloaded: 0, missing_or_failed: [] };
const storageObjects = [];

for (const ref of storageRefs) {
  const signed = await client.storage.from(ref.bucket).createSignedUrl(ref.storage_path, 60);
  if (signed.error || !signed.data?.signedUrl) {
    storageReport.missing_or_failed.push({
      bucket: ref.bucket,
      id: ref.id,
      path: ref.storage_path,
      reason: signed.error?.message || 'no_url',
    });
    continue;
  }
  const resp = await fetch(signed.data.signedUrl);
  if (!resp.ok) {
    storageReport.missing_or_failed.push({
      bucket: ref.bucket,
      id: ref.id,
      path: ref.storage_path,
      reason: `HTTP ${resp.status}`,
    });
    continue;
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const safeRel = ref.storage_path.replace(/[^a-zA-Z0-9._/-]/g, '_').replace(/^\/+/, '');
  const fullDest = path.join(outDir, 'storage', ref.bucket, safeRel);
  fs.mkdirSync(path.dirname(fullDest), { recursive: true });
  fs.writeFileSync(fullDest, buf);
  const manifestRel = path.join('storage', ref.bucket, safeRel).replace(/\\/g, '/');
  checksums[manifestRel] = sha256(buf);
  storageObjects.push({
    bucket: ref.bucket,
    storage_path: ref.storage_path,
    mime_type: ref.mime_type,
    backup_rel_path: manifestRel,
  });
  storageReport.downloaded += 1;
}

const manifest = {
  created_at: new Date().toISOString(),
  target_host: supabaseUrl.replace(/https:\/\/[^.]+\./, 'https://[PROJECT].'),
  counts,
  missing_tables: missingTables,
  auth_snapshot_present: true,
  storage: storageReport,
  storage_objects: storageObjects,
  checksums,
};

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
verifyManifest(outDir);
await client.auth.signOut();

console.log(`BACKUP_DIR=${outDir}`);
console.log(`BACKUP_COUNTS=${JSON.stringify(counts)}`);
console.log(`STORAGE_DOWNLOADED=${storageReport.downloaded}/${storageReport.total_records}`);
