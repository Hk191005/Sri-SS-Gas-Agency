# SRI SS GAS AGENCY V2.0 — FINAL PRODUCTION RELEASE REPORT

**Report Updated:** 2026-12-18 (IST / `Asia/Kolkata`)  
**Repository:** `https://github.com/Hk191005/Sri-SS-Gas-Agency`  
**Release Branch:** `feature/gas-agency-v2-production-hardening` (`main` untouched / not merged)  
**Final Production Readiness Classification:** **`NOT READY FOR PRODUCTION — LOCAL STAGING & CORRECTIVE MIGRATIONS VERIFIED; BLOCKED ON ACCOUNT AUTH RECONNECT, REMOTE STAGING GATE COMPLETION, BACKUPS, AUTH SETTINGS & OWNER APPROVAL`**

---

## 1. Account Connectivity & Website URL Status

- **Configured Legacy URL Check:** `https://ssgasagency.netlify.app` ([`src/lib/supabase.ts`](src/lib/supabase.ts)) previously returned **HTTP `404 Not Found`** for `/`, `/sw.js`, and `/.env`. Live production Netlify site identity and headers remain **BLOCKED** until Netlify CLI is authenticated and the linked site is verified.
- **CLI / MCP Connectivity Observed:**
  - `github-mcp-server`: Returning `401 Bad credentials` (token expired/revoked); `gh` CLI is not installed (`winget install --id GitHub.cli` optional if PR automation is desired, or use GitHub Web UI compare link).
  - `netlify-cli` (`npx -y netlify-cli`): Not logged in (`npx netlify-cli login` required interactively in browser to run `npx netlify-cli sites:list` and confirm the real Netlify Site ID/URL).
  - `supabase` CLI (`3.5.0`) / MCP: Supabase MCP (`call_mcp_tool`) became unavailable in the current session after a server restart, and CLI requires `npx supabase login` (or `SUPABASE_ACCESS_TOKEN`).
- **Pull Request Compare URL (Not Merged):**  
  `https://github.com/Hk191005/Sri-SS-Gas-Agency/compare/main...feature/gas-agency-v2-production-hardening`

---

## 2. Remote Free-Tier Staging & Mandatory Release Gate Status

- **Free-Tier Remote Staging Project Provisioned (`$0 tier_free`):**
  - **Organization:** `Sri SS Gas Agency`
  - **Project Name:** `Sri SS Gas Agency Staging`
  - **Project Ref:** `zngdtncyqflogqnzzbkl`
  - **API URL:** `https://zngdtncyqflogqnzzbkl.supabase.co` (`ap-south-1`, `ACTIVE_HEALTHY`, PostgreSQL `17.12`)
  - **Schema Push & Remote Gate Execution Status:** **BLOCKED** in this session because Supabase MCP disconnected after server restart and CLI lacks `SUPABASE_ACCESS_TOKEN` (`migrations: []` on `zngdtncyqflogqnzzbkl`).
  - **Mandatory Release Gate Workflow:** [`.github/workflows/release-verification-gate.yml`](.github/workflows/release-verification-gate.yml) runs `PRODUCTION_BUILD_STRICT: 'true'` and `node test_db_integration_v2.mjs --require-full-auth` without `continue-on-error` and exits with code `2` when staging secrets are absent.
  - **Owner Setup Needed for Remote Gate:** Push repository migrations cleanly to `zngdtncyqflogqnzzbkl` using `supabase link --project-ref zngdtncyqflogqnzzbkl && supabase db push`, create synthetic `admin` and `non-admin` staging test users (`admin_users`), and configure GitHub Actions secrets/vars (`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_TEST_ADMIN_*`, `STAGING_TEST_USER_*`, `STAGING_TEST_DISABLED_ADMIN_*`).

---

## 3. Production Baseline, Schema Drift & Corrective Migrations (NOT EXECUTED ON PRODUCTION)

No production data, auth records, or schema in `fvhrydfquqkyyrbahzxh` were modified.

### Baseline Snapshot (`fvhrydfquqkyyrbahzxh`, Read-Only)
- **Customers:** `44` total (`37` `customer_documents` rows)
- **Sales & Collections:** `77` `purchases`, `75` `payments`, `43` `deposits`
- **Supplier Purchases:** `32` confirmed (`66` qty) + `3` cancelled (`9` qty)
- **Movements & Logs:** `19` `cylinder_movements`, `5` `inventory_opening_balances`

### Resolving Migration `20261202171501` Drift (Without Rewriting History)
- **Finding:** `supabase_migrations.schema_migrations` records `20261202171501` (`v2_security_search_and_export_hardening`) with `pg_trgm` enabled, while `rate_limit_events`, `check_rate_limit`, `search_customers_for_sale`, `prepare_customer_proof_export`, `idx_customers_trgm_*`, `supplier-bills` / `expense-receipts` private buckets, split `audit_logs` immutability policies, and `public.update_supplier_purchase` (`GREATEST` replacing broken `GREATER`) are missing.
- **Created Corrective Forward Migration:** [`supabase/migrations/20261209000001_v2_corrective_forward_security_and_search_sync.sql`](supabase/migrations/20261209000001_v2_corrective_forward_security_and_search_sync.sql) — strictly idempotent, preserves existing data/migration history.
- **Verified Local Drift Reconstruction Proof (Docker PostgreSQL 17.12):**
  - Reconstructed pre-V2 baseline + `20261202171501` drift + `GREATER(0,1)` bug (`PRE-DRIFT CHECK: f|f|f|f`).
  - Applied `20261209000001` + `20261209000002`: **`POST-CORRECTIVE CHECK: t|t|t|t|t|t|t`** (all 7 drifted tables, RPCs, trigram indexes, private buckets, and cutover RPC verified).

---

## 4. Inventory Discrepancy Root Cause & Cutover Reconciliation Workflow

- **Root Cause Identified (Read-Only):**
  - `agency_settings` retained defaults (`opening_stock_4kg: 40`, `12kg: 150`, `17kg: 60`, `21kg: 80`), while `inventory_opening_balances` was lowered to `4, 0, 1, 0, 0`.
  - Historical recorded sales (`18` x `4 kg`, `38` x `12 kg`, `23` x `17 kg`; earliest sale `2026-06-06`, earliest supplier purchase `2026-06-03`) exceed opening + confirmed supplier purchases (`4+9=13`, `0+37=37`, `1+20=21`), creating implicit math deficits of `4 kg: -5`, `12 kg: -1`, `17 kg: -2`.
  - Per non-fabrication rules, these are **not** auto-recognized as P&L losses and historical records are untouched.
- **Implemented Cutover Workflow:**
  - Migration: [`supabase/migrations/20261209000002_v2_inventory_cutover_reconciliation.sql`](supabase/migrations/20261209000002_v2_inventory_cutover_reconciliation.sql) (`reconcile_inventory_cutover_v2(date, jsonb, text, text)`)
  - Rollback: [`supabase/migrations/rollback/20261209000002_rollback_inventory_cutover_reconciliation.sql`](supabase/migrations/rollback/20261209000002_rollback_inventory_cutover_reconciliation.sql) (tested cleanly `t -> f -> t` locally)
  - UI & API: [`src/lib/db.ts`](src/lib/db.ts) (`reconcileInventoryCutover`), [`src/components/cylinders/CutoverReconciliationModal.tsx`](src/components/cylinders/CutoverReconciliationModal.tsx), [`src/pages/Cylinders.tsx`](src/pages/Cylinders.tsx).
  - Enforces transaction-scoped `pg_advisory_xact_lock`, `unit_cost = NULL` (no unverified COGS distortion), same-date & idempotency duplicate blocking, `audit_logs` attribution, and automatic carry-forward into subsequent months.

---

## 5. Production Backup Tooling & Storage Verification

- **Created Backup & Verification Script:** [`scripts/backup-production.mjs`](scripts/backup-production.mjs)
  - Exports all `28` application/audit tables to `%LOCALAPPDATA%/SriSSGasAgency/backups` (never inside repo or `dist/`).
  - Downloads private `customer-documents` binaries via short-lived `60s` signed URLs.
  - Writes SHA-256 checksums to `manifest.json` and validates integrity via `--verify <backup-dir>`.
- **Local Staging Backup Proof:** Verified `BACKUP_COUNTS` export across 28 tables, `STORAGE_DOWNLOADED=3/3` private files, and `PASS: Verified 31 backup file checksums` (`exit 0`).
- **Production Backup Status:** **PENDING OWNER EXECUTION** prior to running production migrations (`fvhrydfquqkyyrbahzxh` runs on Supabase `tier_free`, which has no managed daily backups or PITR).

---

## 6. Authentication Hardening & Non-Locking-Out TOTP MFA

- **Client TOTP MFA Implementation:**
  - [`src/context/AuthContext.tsx`](src/context/AuthContext.tsx): Evaluates `aal1 -> aal2` dynamically; requires 6-digit TOTP only when the signed-in admin already has a verified TOTP factor (`aal1` admins without an enrolled factor retain uninterrupted access).
  - [`src/pages/Login.tsx`](src/pages/Login.tsx): Presents 6-digit TOTP challenge screen when `mfaRequired === true`.
  - [`src/pages/Settings.tsx`](src/pages/Settings.tsx): Section 10 (**Two-Factor Authentication (TOTP MFA)**) supports QR SVG enrollment, manual setup secret, `challengeAndVerify`, active factor listing, and factor removal/recovery.
- **Live GoTrue MFA Proof (Local Docker Supabase):** Verified `enroll` -> `challengeAndVerify` -> fresh password sign-in (`aal1 -> aal2` required & verified cleanly) -> `unenroll` recovery (`PASS`).
- **Pending Production Auth Changes (Require Owner Approval):**
  1. Set `disable_signup: true` in production Auth settings.
  2. Enable leaked password protection (HaveIBeenPwned) if supported on plan.
  3. Set provider minimum password length >= `10` chars + complexity in Supabase Auth settings.
  4. Review stale unconfirmed `auth.users` ID `680c132d-7789-407f-9fe8-b557eab8c92b` (unmodified; never delete without approval).
  5. Both active admins enroll TOTP MFA in **Settings → Section 10** after V2 deployment and record backup recovery steps.

---

## 7. Security, Build, Dependency & Secret Verification Summary

Executed cleanly after all final code edits:
- **Case-Exact Import Check (`node scripts/check-case-paths.mjs`):** `Checked 127 source/test files` — **`0` mismatches**.
- **TypeScript (`npx tsc --noEmit`):** **`0` errors**.
- **Lint (`npm run lint` / `oxlint`):** **`0` errors** (`80` warnings across `88` files).
- **Production Vite Build (`npm run build`):** Built cleanly in `9.54s` (`0` `.map` files in `dist/assets`).
- **Strict Production Config Guard (`PRODUCTION_BUILD_STRICT=true npx vite build` with placeholder URL):** Refused build cleanly (`exit 1`, `[SECURITY GATE] Refusing strict production build...`).
- **Offline Security & Hardening (`node test_hardening_verification.mjs --offline`):** **`24 PASSED | 0 FAILED`**.
- **Selective Customer PDF Export (`node test_bulk_customer_proof_export.mjs`):** **`25 PASSED | 0 FAILED`**.
- **Offline V2 Suite (`node test_v2_verification.mjs --offline`):** **`18 PASSED | 0 FAILED`**.
- **Financial Reconciliation (`node test_reconciliation_v2.mjs`):** **`3 PASSED | 0 FAILED`** (`-₹56,000` cash flow benchmark, WAC `₹1,100`/`₹4,000`, carry-forward, loan principal separation).
- **Playwright Route & Overflow (`node test_playwright_v2.mjs`):** **`16 PASSED | 0 FAILED`**.
- **Playwright Taste Skill 8-Viewport Visual Audit (`node test_taste_visual_v2.mjs`):** **`39 PASSED | 0 FAILED`** (`320px`–`1920px` across all 10 routes on Chromium; Firefox/WebKit binaries not installed locally).
- **Local Drifted Docker DB Integration Suite (`node test_db_integration_v2.mjs --require-full-auth`):** **`20 PASSED | 0 FAILED`** (includes physical cutover reconciliation, duplicate blocking, Jan 2027 carry-forward, `pg_advisory_xact_lock` concurrency, immutable `audit_logs`, persistent `RATE_LIMIT_EXCEEDED`, and live `get_financial_report_v2()` rupee parity).
- **Dependency Vulnerability Audit:**
  - `npm audit --omit=dev`: **`0` production vulnerabilities** (`found 0 vulnerabilities`).
  - `npm audit`: `5` moderate dev-only advisories (`0` critical, `0` high; `0` low), confined to build-time dev dependencies (non-breaking zero runtime exposure).
- **Dual Secret Scan:**
  - Custom (`node scripts/scan-git-secrets.mjs`): `Scanned 3134011 bytes of git history diff. PASS: 0 secrets detected across git history.`
  - Official Gitleaks (`docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:latest git /repo --redact`): `32 commits scanned (~2.49 MB) — no leaks found`.

---

## 8. Consolidated Owner Approval & Execution Sequence

1. **Reconnect Accounts & Verify Netlify Site:** Re-authenticate GitHub MCP PAT / optional `gh`, run `npx netlify-cli login` and `npx netlify-cli sites:list` to identify the real Netlify site URL, and configure Netlify preview env vars pointing to staging `zngdtncyqflogqnzzbkl` (never production).
2. **Finish Remote Staging Gate (`zngdtncyqflogqnzzbkl`):** Push schema migrations cleanly to `zngdtncyqflogqnzzbkl`, create synthetic staging test accounts, set GitHub staging secrets/vars, and confirm `.github/workflows/release-verification-gate.yml` passes end-to-end plus branch protection on `main`.
3. **Run & Verify Production Backups:** Run `node scripts/backup-production.mjs` against `fvhrydfquqkyyrbahzxh` and verify integrity with `node scripts/backup-production.mjs --verify <BACKUP_DIR>` outside the repository.
4. **Approve & Execute Production Migrations:** Apply `20261209000001_v2_corrective_forward_security_and_search_sync.sql`, `20261202000002_v2_inventory_supplier_expenses_and_finance.sql`, and `20261209000002_v2_inventory_cutover_reconciliation.sql`.
5. **Approve Production Auth Settings & Account Review:** Disable public signups (`disable_signup: true`), enable leaked password protection & 10-char password minimum, authorize disposition of `680c132d-7789-407f-9fe8-b557eab8c92b`, and enroll admin TOTP MFA in **Settings → Section 10**.
6. **Enter Verified Physical Stock Cutover:** In **Cylinders → Cutover Reconcile**, record actual physical full/empty/damaged quantities with documented cutover date and reason.
7. **Final Promotion:** Merge approved PR from `feature/gas-agency-v2-production-hardening` into `main`, verify live production HTTP headers + non-destructive smoke tests + pre/post record counts. Rollback scripts in `supabase/migrations/rollback/` drop V2 RPCs cleanly without destroying populated financial or customer rows.
