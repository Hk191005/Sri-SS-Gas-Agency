/**
 * SRI SS GAS AGENCY V2.0 — Logical Database & Private Storage Backup Tool
 *
 * Exports verified JSON snapshots of all business tables and private
 * `customer-documents` storage objects outside the repository/Git tree,
 * recording exact counts and SHA-256 checksums for integrity & restore checks.
 *
 * Usage:
 *   node scripts/backup-production.mjs                  (backup using admin sign-in env)
 *   node scripts/backup-production.mjs --verify <dir>   (verify SHA-256 checksums)
 *
 * Environment variables (provided via runtime shell, never logged):
 *   BACKUP_SUPABASE_URL / VITE_SUPABASE_URL
 *   BACKUP_SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY
 *   BACKUP_ADMIN_EMAIL & BACKUP_ADMIN_PASSWORD
 *   BACKUP_OUT_DIR (optional; defaults to %LOCALAPPDATA%/SriSSGasAgency/backups or ~/backups)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { loadLocalEnvIfPresent } from './ci-env.mjs';

loadLocalEnvIfPresent('.env');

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

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function resolveSafeBackupRoot() {
  const repoRoot = path.resolve('.');
  const requested = process.env.BACKUP_OUT_DIR ? path.resolve(process.env.BACKUP_OUT_DIR) : null;
  const fallbackBase =
    process.env.LOCALAPPDATA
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
const storageDir = path.join(outDir, 'storage', 'customer-documents');
fs.mkdirSync(tablesDir, { recursive: true });
fs.mkdirSync(storageDir, { recursive: true });

const counts = {};
const checksums = {};
const missingTables = [];

for (const table of TABLES) {
  const res = await fetchAllRows(client, table);
  if (!res.exists) {
    missingTables.push(table);
    continue;
  }
  counts[table] = res.rows.length;
  const relPath = path.join('tables', `${table}.json`).replace(/\\/g, '/');
  const serialized = JSON.stringify(res.rows, null, 2);
  fs.writeFileSync(path.join(outDir, relPath), serialized, 'utf8');
  checksums[relPath] = sha256(serialized);
}

// Export customer-documents storage binaries via short-lived signed URLs
const docMetaPath = path.join(tablesDir, 'customer_documents.json');
const docRows = fs.existsSync(docMetaPath) ? JSON.parse(fs.readFileSync(docMetaPath, 'utf8')) : [];
const storageReport = { total_records: docRows.length, downloaded: 0, missing_or_failed: [] };

for (const doc of docRows) {
  const spath = doc.storage_path;
  if (!spath) continue;
  const signed = await client.storage.from('customer-documents').createSignedUrl(spath, 60);
  if (signed.error || !signed.data?.signedUrl) {
    storageReport.missing_or_failed.push({ id: doc.id, path: spath, reason: signed.error?.message || 'no_url' });
    continue;
  }
  const resp = await fetch(signed.data.signedUrl);
  if (!resp.ok) {
    storageReport.missing_or_failed.push({ id: doc.id, path: spath, reason: `HTTP ${resp.status}` });
    continue;
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const safeRel = spath.replace(/[^a-zA-Z0-9._/-]/g, '_').replace(/^\/+/, '');
  const fullDest = path.join(storageDir, safeRel);
  fs.mkdirSync(path.dirname(fullDest), { recursive: true });
  fs.writeFileSync(fullDest, buf);
  const manifestRel = path.join('storage', 'customer-documents', safeRel).replace(/\\/g, '/');
  checksums[manifestRel] = sha256(buf);
  storageReport.downloaded += 1;
}

const manifest = {
  created_at: new Date().toISOString(),
  target_host: supabaseUrl.replace(/https:\/\/[^.]+\./, 'https://[PROJECT].'),
  counts,
  missing_tables: missingTables,
  storage: storageReport,
  checksums,
};

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
verifyManifest(outDir);
await client.auth.signOut();

console.log(`BACKUP_DIR=${outDir}`);
console.log(`BACKUP_COUNTS=${JSON.stringify(counts)}`);
console.log(`STORAGE_DOWNLOADED=${storageReport.downloaded}/${storageReport.total_records}`);
