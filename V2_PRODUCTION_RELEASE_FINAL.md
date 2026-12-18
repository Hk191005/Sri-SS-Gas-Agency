# SRI SS GAS AGENCY V2.0 — FINAL PRODUCTION RELEASE REPORT

**Report Updated:** 2026-12-18 (IST / `Asia/Kolkata`)  
**Repository:** `https://github.com/Hk191005/Sri-SS-Gas-Agency`  
**Release Branch:** `feature/gas-agency-v2-production-hardening` (`main` untouched / not merged)  
**Final Production Readiness Classification:** **`NOT READY FOR PRODUCTION — ALL LOCAL DRIFTED DB, AAL2 MFA, CUTOVER UI, BACKUP/RESTORE & OFFLINE CI CHECKS PASSED; BLOCKED ON ACCOUNT AUTH RECONNECT, REMOTE STAGING GATE EXECUTION, PREVIEW LINKING, LIVE BACKUP & OWNER APPROVAL`**

---

## 1. Account Connectivity & Website URL Status

- **Legacy Netlify URL Check:** `https://ssgasagency.netlify.app` previously returned HTTP `404`.
- **Blocked Auth/CLI Access:**
  - `github-mcp-server`: Returning `401 Bad credentials`; `gh` CLI is not installed (`winget install --id GitHub.cli` optional, or use GitHub PR compare link).
  - `netlify-cli`: Not logged in (`npx netlify-cli login` required interactively to run `npx netlify-cli sites:list`, identify the actual Netlify site/URL, and link preview env vars to staging `zngdtncyqflogqnzzbkl`).
  - `supabase` CLI / MCP: Supabase MCP (`call_mcp_tool`) unavailable after server restart and CLI requires `npx supabase login` / `SUPABASE_ACCESS_TOKEN`.
- **Pull Request Compare URL (Not Merged):**  
  `https://github.com/Hk191005/Sri-SS-Gas-Agency/compare/main...feature/gas-agency-v2-production-hardening`

---

## 2. Remote Free-Tier Staging (`zngdtncyqflogqnzzbkl`) & Mandatory Release Gate

- **Project Identity & Eligibility:** **`Sri SS Gas Agency Staging`** (`zngdtncyqflogqnzzbkl`, `https://zngdtncyqflogqnzzbkl.supabase.co`, `ap-south-1`, `$0 tier_free`, `ACTIVE_HEALTHY`, PostgreSQL `17.12`).
- **Verified Remote Connectivity (`2026-12-18`):**
  - `GET /auth/v1/settings` returned HTTP `200` (`email: true`, `anonymous_users: false`, `mailer_autoconfirm: false`, `disable_signup: false`).
  - `GET /rest/v1/customers?select=id&limit=1` returned `{"code":"PGRST205","message":"Could not find the table 'public.customers' in the schema cache"}`, confirming live PostgREST reachability and `0` applied application migrations (`migrations: []`).
- **Remote Gate Blocker:** Pushing migrations & running [`.github/workflows/release-verification-gate.yml`](.github/workflows/release-verification-gate.yml) against `zngdtncyqflogqnzzbkl` is blocked until owner runs `npx supabase login` (or reconnects Supabase MCP), pushes migrations to `zngdtncyqflogqnzzbkl`, creates synthetic staging accounts, and sets GitHub Actions staging secrets/vars.

---

## 3. Production Schema Drift, Corrective Migrations & Repeated/Rollback Proof

- **Production Baseline Snapshot (`fvhrydfquqkyyrbahzxh`, Read-Only / Unmodified):** `44` customers, `37` `customer_documents`, `77` sales (`purchases`), `75` `payments`, `43` `deposits`, `32` confirmed + `3` cancelled `supplier_purchases`, `19` `cylinder_movements`, `5` `inventory_opening_balances`. `update_supplier_purchase` on production still contains `GREATER(...)` while `20261202171501` drift left `rate_limit_events`, `check_rate_limit`, `search_customers_for_sale`, `prepare_customer_proof_export`, trigram indexes, `supplier-bills`/`expense-receipts` buckets, and split `audit_logs` policies missing.
- **Verified Migrations & Rollbacks (Isolated Local Drifted Docker PostgreSQL `17.12`):**
  - [`supabase/migrations/20261209000001_v2_corrective_forward_security_and_search_sync.sql`](supabase/migrations/20261209000001_v2_corrective_forward_security_and_search_sync.sql): Healed simulated `20261202171501` drift (`PRE-DRIFT: f|f` -> healed cleanly).
  - [`supabase/migrations/20261209000002_v2_inventory_cutover_reconciliation.sql`](supabase/migrations/20261209000002_v2_inventory_cutover_reconciliation.sql) + [`supabase/migrations/rollback/20261209000002_rollback_inventory_cutover_reconciliation.sql`](supabase/migrations/rollback/20261209000002_rollback_inventory_cutover_reconciliation.sql): Hardened with date-level `pg_advisory_xact_lock` and audit-log same-date deduplication (catches zero-delta cutovers).
  - [`supabase/migrations/20261209000003_v2_mfa_aal2_enforcement.sql`](supabase/migrations/20261209000003_v2_mfa_aal2_enforcement.sql) + [`supabase/migrations/rollback/20261209000003_rollback_mfa_aal2_enforcement.sql`](supabase/migrations/rollback/20261209000003_rollback_mfa_aal2_enforcement.sql): Upgrades `public.is_admin()` to require JWT `aal = 'aal2'` whenever an admin has a verified MFA factor in `auth.mfa_factors`, while preserving AAL1 access for admins without enrolled factors (zero accidental lockout).
  - **Repeated Execution Parity Proof:** Re-executed `000001`, `000002`, and `000003` twice over populated synthetic tables (`1|1|1 === 1|1|1` — `0` dropped or duplicated rows).
  - **Rollback & Re-Apply Proof:** Executed rollbacks `000003` & `000002` (`f|f`) and re-applied (`t|t`) cleanly.

---

## 4. Inventory Discrepancies & Cutover Reconciliation Verification

- **Root Cause (Unaltered on Production):** `inventory_opening_balances` (`4, 0, 1, 0, 0`) vs higher `agency_settings` defaults (`40, 150, 60, 80`) and historical sales (`18` x `4 kg`, `38` x `12 kg`, `23` x `17 kg`) produce implicit negative deficits (`4 kg: -5`, `12 kg: -1`, `17 kg: -2`). No physical loss was fabricated.
- **Database & Playwright UI Verification:**
  - `test_db_integration_v2.mjs --require-full-auth`: Verified invalid `< 5`-char reason rejection, negative physical quantity rejection, parallel concurrent `reconcile_inventory_cutover_v2` deduplication (`applied_count = 1`, `deduplicated_count = 1`), unchanged historical `cogs` & `net_operating_profit` in `get_financial_report_v2()`, and Jan 2027 monthly carry-forward.
  - Playwright live browser on `/cylinders`: Exercised [`CutoverReconciliationModal.tsx`](src/components/cylinders/CutoverReconciliationModal.tsx) — verified short-reason validation, physical full/empty/damaged submission, inline modal error + toast duplicate same-date blocking.

---

## 5. Complete TOTP MFA & Database AAL2 Boundary Verification

Executed live against local Docker GoTrue + PostgreSQL + Vite preview browser UI:
- **Zero Lockout Before Enrollment:** Verified admin without MFA retains AAL1 REST/RPC access (`get_financial_report_v2`).
- **Enrollment & QR Validation:** [`Settings.tsx`](src/pages/Settings.tsx) Section 10 generated base32 secret and valid `data:image/svg+xml` QR SVG; rejected invalid TOTP `'000000'` and activated `VERIFIED` status on valid 6-digit TOTP.
- **Database AAL2 Enforcement (`20261209000003`):** Pre-MFA AAL1 token for MFA-enabled admin returned `0` rows from `customers`, failed privileged RPCs (`get_financial_report_v2`, `reconcile_inventory_cutover_v2`), failed `customer-documents` storage listing, and was rejected from `mfa.unenroll` removal (`AAL2` required).
- **UI Challenge, Refresh, Logout & Recovery:** Verified UI `Logout`, [`Login.tsx`](src/pages/Login.tsx) 6-digit MFA step (rejected `'000000'`, unlocked dashboard on valid TOTP), session `refreshSession()` & browser reload preserving `aal2`, and `Remove Device` recovery cleanly restoring AAL1 login.

---

## 6. Logical + Auth + Storage Backup & Isolated Restoration Verification

Upgraded [`scripts/backup-production.mjs`](scripts/backup-production.mjs) to export all `28` `public.*` tables, sanitized Auth config/roster (`auth_snapshot.json`), and all `3` private storage buckets (`customer-documents`, `supplier-bills`, `expense-receipts`) with SHA-256 `manifest.json`, plus `--verify` and `--restore` (explicitly blocked from targeting production project ref `fvhrydfquqkyyrbahzxh`):
- **Verified Local Backup -> Wipe -> Restore Parity:**
  - Exported all `28` tables (`auth_snapshot.json`, `STORAGE_DOWNLOADED=1/1`, `30` SHA-256 checksums verified).
  - Verified `--restore` refuses `https://fvhrydfquqkyyrbahzxh.supabase.co` (`REFUSED`).
  - Wiped isolated DB rows cleanly (`purchases = 0`) and ran `--restore`: **`RESTORE_PARITY_VERIFIED=28/28_TABLES`** and **`RESTORE_STORAGE_VERIFIED=1/1`** (verified signed-URL fetch + SHA-256 binary equality).

---

## 7. Complete Verification Suite Counts (Post-Final Edits)

- `node scripts/check-case-paths.mjs`: `0` mismatches across `127` files.
- `npx tsc --noEmit`: `0` errors | `npm run lint` (`oxlint`): `0` errors (`80` warnings across `88` files).
- `npm run build`: succeeded cleanly (`0` `.map` files); `PRODUCTION_BUILD_STRICT=true npx vite build` with placeholder URL: rejected (`exit 1`).
- `node test_hardening_verification.mjs --offline`: **`24 PASSED | 0 FAILED`**.
- `node test_bulk_customer_proof_export.mjs`: **`25 PASSED | 0 FAILED`**.
- `node test_v2_verification.mjs --offline`: **`18 PASSED | 0 FAILED`**.
- `node test_reconciliation_v2.mjs`: **`3 PASSED | 0 FAILED`**.
- `node test_playwright_v2.mjs`: **`16 PASSED | 0 FAILED`**.
- `node test_taste_visual_v2.mjs`: **`39 PASSED | 0 FAILED`** (Chromium across `320px`–`1920px`).
- `node test_db_integration_v2.mjs --require-full-auth` (drifted local Docker PostgreSQL `17.12`): **`20 PASSED | 0 FAILED`**.
- `npm audit --omit=dev`: **`0` production vulnerabilities** (`found 0 vulnerabilities`).
- `npm audit`: `0` critical, `0` high, `5` moderate dev-only advisories, `0` low.
- `node scripts/scan-git-secrets.mjs`: **`0` secrets** (`3,241,246` bytes diff) | `gitleaks git /repo --redact`: **`33` commits (`~2.57 MB`) — `no leaks found`**.

---

## 8. Required Owner Actions Before Production Release

1. Reconnect GitHub MCP PAT (or open PR via `compare/main...feature/gas-agency-v2-production-hardening`), run `npx netlify-cli login` + `npx netlify-cli sites:list` to identify the real Netlify site/preview URL and bind previews to `zngdtncyqflogqnzzbkl`, and run `npx supabase login` (or reconnect Supabase MCP) to push migrations + run [.github/workflows/release-verification-gate.yml](.github/workflows/release-verification-gate.yml) against `zngdtncyqflogqnzzbkl`.
2. Execute & verify `node scripts/backup-production.mjs` + `--verify <dir>` outside Git before any production DDL.
3. Approve running production migrations (`20261209000001`, `20261202000002`, `20261209000002`, `20261209000003`) on `fvhrydfquqkyyrbahzxh`.
4. Approve production Auth changes (`disable_signup: true`, leaked password protection, password length >= `10`, and decision on unconfirmed user `680c132d-7789-407f-9fe8-b557eab8c92b`).
5. Provide/enter verified physical cylinder stock (`4 kg`, `12 kg`, `17 kg`, `21 kg`, `33 kg`) via **Cylinders → Cutover Reconcile** after release, then approve merging `feature/gas-agency-v2-production-hardening` into `main` & deploying production.
