# SRI SS GAS AGENCY V2.0 — RELEASE SIGN-OFF REPORT

**Release Branch:** `feature/gas-agency-v2-production-hardening`  
**Target Branch:** `main` (not merged)  
**Classification:** **`STAGING VERIFIED (LOCAL DOCKER SUPABASE) — PENDING REMOTE STAGING GATE & OWNER APPROVALS`** *(NOT READY FOR PRODUCTION promotion until Section 7 blockers & Section 8 approvals complete)*  
**Currency / Business Timezone:** `INR (₹)` / `Asia/Kolkata`  

---

## 1. Isolated Staging Environment Status

- **Tooling Verified:** Docker Desktop `29.7.2`, WSL 2 (`docker-desktop`), Supabase CLI `3.5.0` (`npx -y supabase`).
- **Environment:** Dedicated local isolated Supabase stack (`postgres:17.12`, `gotrue:v2.199.0`, `postgrest:v16.6`, `storage-api:v1.103.0`, `kong:2.8.1`, `realtime:v2.181.0`, `mailpit:v1.31.3`) running at `http://127.0.0.1:54321` / `postgresql://postgres:postgres@127.0.0.1:54322/postgres` (`$0` subscription cost, completely isolated from production project `fvhrydfquqkyyrbahzxh`).
- **Synthetic Data Rule:** All staging tests used isolated synthetic user accounts (`e2e-admin@staging.local`, `e2e-user@staging.local`, `e2e-disabled@staging.local`) and synthetic cylinder/customer/PNG proof fixtures. No production data or identity documents were copied.

---

## 2. Database Migration & Rollback Verification Results

Reconstructed pre-V2 baseline schema from repository migrations (plus 2026-09-03 schema parity RPCs/columns observed on production) cleanly against PostgreSQL 17.12 and applied both V2 migrations (`20261202000001_v2_security_search_and_export_hardening.sql` and `20261202000002_v2_inventory_supplier_expenses_and_finance.sql`).

### Critical Issues Discovered & Fixed During Staging Reconstruction
1. **Empty-DB `setval` crash (`20260907000000_customer_renumber_merge_and_docs.sql`):** Fixed `setval('customer_code_seq', 0, true)` failing on empty tables (`v_count = 0`); now sets `(1, false)` cleanly when empty.
2. **Concurrent sale/return race condition (`20261202000002`):** Added transaction-scoped `pg_advisory_xact_lock(hashtext(v_type_id::text))` in `create_sale_transaction_v2`, `create_supplier_purchase_v2`, and `record_supplier_empty_return_v2` before checking inventory balances.
3. **Migration re-apply double-backfill bug (`20261202000002`):** Historical `inventory_ledger` backfill previously checked only `ON CONFLICT (idempotency_key)`, which could double-insert `BACKFILL_SPUR_*`, `BACKFILL_SALE_*`, and `BACKFILL_CMOV_*` rows alongside live `SPUR_IN_*` / `SALE_OUT_*` / `SALE_RET_*` rows on re-application. Reordered `purchases.status` alteration before backfill and added `NOT EXISTS` checks (including excluding cancelled sales and matching `cm.reference_id`).
4. **Rollback script signature & sequence dependency bugs (`rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql`):** Updated `DROP FUNCTION IF EXISTS` signatures to match exact PostgreSQL parameter types and moved `DROP FUNCTION generate_expense_code()` inside the conditional empty-table cleanup block so populated `expenses` rows remain intact.

### Verified Database State
- **RLS Enabled:** `33 / 33` `public.*` tables (`rowsecurity = t`) + `storage.objects` private buckets (`customer-documents`, `supplier-bills`, `expense-receipts`).
- **Extensions:** `pg_trgm` and `uuid-ossp` in `extensions` schema.
- **Rollback + Re-apply Proof:** Executed Rollback 02 -> Rollback 01 -> verified `0` remaining V2 RPCs -> preserved populated `inventory_ledger` (7 rows), `expenses` (3 rows), `expense_payments` (3 rows), `supplier_cylinder_deposits` (1 row), `supplier_deposit_settlements` (1 row) -> cleanly re-applied V2 migrations `01` & `02` with exact `7 -> 7` ledger row parity (`0` duplicate backfill rows).

---

## 3. Authenticated Staging Database Integration Test Results

Executed live against local Docker Supabase (`test_db_integration_v2.mjs --require-full-auth`): **`19 PASSED | 0 FAILED`**

| Verification Area | Outcome | Evidence Summary |
| :--- | :--- | :--- |
| Anonymous isolation & invalid JWT | **PASS** | `0` rows returned across 12 tables; writes rejected; invalid bearer token returned HTTP `401`; 3 storage buckets & 7 privileged RPCs rejected anon. |
| Non-admin authenticated restriction | **PASS** | Denied `SELECT` across 6 sensitive tables; `admin_users` / `admin_config` escalation blocked; 8 `SECURITY DEFINER` RPCs denied; `customer-documents` list & upload rejected. |
| Disabled/inactive admin (`is_active=false`) | **PASS** | Zero table access; `get_financial_report_v2` rejected by `is_admin()`. |
| Customer CRUD, search & XSS check | **PASS** | Created/edited synthetic customers; `<script>` stored literally; `search_customers_for_sale` case-insensitive partial match succeeded and excluded inactive accounts. |
| Private storage, MIME guard & PDF export RPC | **PASS** | Uploaded valid PNG; `image/svg+xml` upload rejected; `120s` signed URL fetched HTTP `200`; `prepare_customer_proof_export` verified & logged. |
| Persistent server-side rate limiting | **PASS** | `prepare_customer_proof_export` rejected 21st call within 300s with `RATE_LIMIT_EXCEEDED`. |
| Supplier purchase, deposits & settlements | **PASS** | `create_supplier_purchase_v2` (`100 @ ₹1,000`, `₹20,000` deposit) deduplicated idempotently; `record_supplier_empty_return_v2` (`20` returned, `₹4,000` refund) updated empty stock (`60 -> 40`) & deposit (`₹20,000 -> ₹16,000`). |
| Customer sale, negative-stock rollback & duplicates | **PASS** | Oversell (`150 > 100`) failed atomically leaving `0` partial rows; parallel identical `p_idempotency_key` deduplicated; concurrent `25 + 25` sales against `40` stock allowed `1` and blocked `1`; `cancel_sale_transaction_v2` restored full stock (`40`). |
| Inventory adjustments & monthly carry-forward | **PASS** | Damaged bucket adjustment (`+2`) verified; `get_monthly_inventory_report` confirmed Nov closing (`40F / 60E`) equals Dec opening (`40F / 60E`). |
| Expense classification & audit immutability | **PASS** | `create_expense_v2` separated business opex (`₹5,000`), personal withdrawal (`₹3,000`), and loan principal (`₹2,000`); admin `UPDATE`/`DELETE` on `audit_logs` blocked. |

---

## 4. Financial Reconciliation Results (Live PostgreSQL + Offline Engine)

- **Live `get_financial_report_v2()` against Staging PostgreSQL:** Exact match on all 10 metrics for synthetic dataset:
  - Net Sales: `₹72,000` | COGS: `₹60,000` | Gross Profit: `₹12,000`
  - Business Opex (excl. loan principal): `₹5,000` | Net Operating Profit: `₹7,000`
  - Personal Withdrawals: `₹3,000` | Loan Principal Repaid: `₹2,000`
  - Refundable Supplier Deposit Asset: `₹20,000` | Closing Inventory Valuation: `₹40,000`
  - Net Cash Movement: `-₹57,000` (`₹72,000` in - `₹1,29,000` out including `₹1,000` partial loan payment; `-₹56,000` without loan payment)
- **Offline Reconciliation Suite (`test_reconciliation_v2.mjs`):** **`3 PASSED | 0 FAILED`** (Phase 22 `-₹56,000` benchmark, multi-batch Weighted Average Cost `₹1,100`/`₹4,000`, carry-forward, returns & missing-cost disclosure).

---

## 5. Security, Build & Offline Test Verification Results

- **Production Env Guard (`vite.config.ts`):** `enforceProductionSupabaseConfig` tested with `PRODUCTION_BUILD_STRICT=true` + placeholder URL -> rejected build with **exit `1`**. Runtime `Login.tsx` locks sign-in cleanly when `!isSupabaseActive` and `Settings.tsx` enforces matching 10-character complexity rules.
- **PWA Sensitive-Data Caching (`vite.config.ts` -> `dist/sw.js`):** Configured `navigateFallbackDenylist` (`/\/api\//`, `/\/rest\//`, `/\/auth\//`, `/\/storage\//`, `/\/functions\//`) and `NetworkOnly` Workbox `runtimeCaching` rules for `*.supabase.co` and local API ports; verified `NetworkOnly` present in compiled `dist/sw.js`.
- **Headers & CORS:** `netlify.toml` verified (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy`, strict `Content-Security-Policy` without `unsafe-eval`, `no-cache, no-store` on `/index.html` & `/sw.js`).
- **Supabase Auth Settings Audit (Production `fvhrydfquqkyyrbahzxh`, Read-Only):**
  - `email`: `true`, `anonymous_users`: `false`, `mailer_autoconfirm`: `false`.
  - **Open Production Auth Findings (Require Owner Action/Approval):**
    1. `disable_signup: false` — public self-registration is still enabled.
    2. `auth_leaked_password_protection` — HaveIBeenPwned password check is disabled.
    3. `auth.mfa_factors` count = `0` — admin TOTP MFA is not yet enrolled.
    4. `1` unconfirmed non-admin `auth.users` record (`680c132d-7789-407f-9fe8-b557eab8c92b`, created `2026-08-30`, never signed in).
- **Dependency Vulnerabilities & Secret Scan:**
  - `npm audit --omit=dev`: **`0` vulnerabilities** (all 4 severity tiers = `0`).
  - `npm audit`: `4` moderate dev-only advisories (`vite-plugin-pwa@1.3.0 -> workbox-build@7.4.1 -> glob@11.1.0 -> minimatch@10.2.6`, build-time asset globbing only, `fixAvailable` requires semver-major downgrade to `1.1.0`; `0` critical, `0` high).
  - `node scripts/scan-git-secrets.mjs`: **`0` secrets detected** across `3,040,458` bytes of full Git history diff.
- **Local Test & Static Gate Totals (latest run):**
  - `npx tsc --noEmit`: `0` errors
  - `npm run lint` (`oxlint`): `0` errors (`79` warnings)
  - `node scripts/check-case-paths.mjs`: `0` mismatches (`125` files)
  - `node test_hardening_verification.mjs --offline`: `25 PASSED | 0 FAILED`
  - `node test_v2_verification.mjs --offline`: `18 PASSED | 0 FAILED`
  - `node test_bulk_customer_proof_export.mjs`: `25 PASSED | 0 FAILED`
  - `node test_reconciliation_v2.mjs`: `3 PASSED | 0 FAILED`
  - `node test_playwright_v2.mjs`: `16 PASSED | 0 FAILED`
  - `node test_taste_visual_v2.mjs`: `39 PASSED | 0 FAILED` (8 viewports: 320px–1920px)
  - Mandatory release gate negative check (`test_db_integration_v2.mjs --require-full-auth` without secrets): exited cleanly with **`2` (`BLOCKED`)**.

---

## 6. GitHub Actions, Pull Request & Netlify Preview Status

- **CI Workflows:**
  - [`.github/workflows/ci.yml`](.github/workflows/ci.yml): Offline PR/feature checks (`quality-and-offline-tests`, `playwright-ui-and-e2e`, `dependency-and-secret-security`).
  - [`.github/workflows/release-verification-gate.yml`](.github/workflows/release-verification-gate.yml): Separate mandatory promotion gate running strict production build (`PRODUCTION_BUILD_STRICT: 'true'`) and unconditional `node test_db_integration_v2.mjs --require-full-auth` (fails non-zero if staging secrets or test accounts are absent — zero `continue-on-error` or `if:` skip bypasses).
- **Pull Request URL:** **Not created automatically** — `gh` CLI is not installed and `github-mcp-server` returned `401 Bad credentials`. Owner can open the PR at:  
  `https://github.com/Hk191005/Sri-SS-Gas-Agency/compare/main...feature/gas-agency-v2-production-hardening`
- **Netlify Preview URL:** **Not deployed from CLI** — `netlify-cli/27.24.0` returned `Not logged in`. Netlify Deploy Preview generates automatically when the GitHub PR is opened (configure Netlify Deploy Preview env vars against an isolated remote staging Supabase project, never production).

---

## 7. Remaining Blockers & Required Owner Approvals

1. **Remote Staging Supabase & GitHub Release Gate Secrets:** Provision a separate free-tier staging Supabase project (or Supabase Branch) and set `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_TEST_ADMIN_EMAIL`, `STAGING_TEST_ADMIN_PASSWORD`, `STAGING_TEST_USER_EMAIL`, and `STAGING_TEST_USER_PASSWORD` in GitHub Secrets + set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in GitHub Variables before running `release-verification-gate.yml`.
2. **Supabase Production Auth Console Actions (Approval Required):**
   - Set **Disable public signups** (`disable_signup = true`) under Authentication -> Providers / Settings.
   - Enable **Leaked password protection (HaveIBeenPwned)** and enforce minimum 10-character mixed password policy at provider level.
   - Enroll **TOTP MFA** for both active admin accounts (`sshk5318@gmail.com` and `selvarajkm33@gmail.com`).
   - Review & delete/confirm the stale unconfirmed account (`680c132d-7789-407f-9fe8-b557eab8c92b`, created `2026-08-30`).
3. **Pull Request & Netlify Deploy Preview Verification:** Open the PR on GitHub, verify live Netlify Deploy Preview HTTP security headers + CSP + authenticated preview workflows against isolated staging DB.
4. **Production Migration Approval:** Obtain explicit owner sign-off and take a Supabase backup/PITR snapshot before applying `20261202000002_v2_inventory_supplier_expenses_and_finance.sql` to `fvhrydfquqkyyrbahzxh`.

---

## 8. Production Migration & Rollback Plan

1. **Pre-Flight:** Take manual Supabase database backup snapshot (`fvhrydfquqkyyrbahzxh`); record pre-migration row counts (`customers`, `customer_documents`, `purchases`, `supplier_purchases`, `payments`, `audit_logs`).
2. **Apply Migration:** Run [`supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql) inside its transaction block (`20261202000001` is already active on production as `20261202171501`).
3. **Post-Migration Verification:** Verify `inventory_ledger` historical backfill counts match `supplier_purchase_items` (confirmed), non-cancelled `purchase_items`, and `cylinder_movements`; smoke-test `get_monthly_inventory_report` and `get_financial_report_v2`.
4. **Rollback (if needed):** Execute [`supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql) (non-destructive: drops V2 RPCs cleanly and preserves any non-empty V2 tables) and revert Netlify deployment to V1 build.
