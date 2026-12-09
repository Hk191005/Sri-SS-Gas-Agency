# SRI SS GAS AGENCY V2.0 — FINAL PRODUCTION RELEASE REPORT

**Report Generated:** 2026-12-09 (IST / `Asia/Kolkata`)  
**Repository:** `https://github.com/Hk191005/Sri-SS-Gas-Agency`  
**Release Branch:** `feature/gas-agency-v2-production-hardening` (`main` untouched / not merged)  
**Final Production Readiness Classification:** **`NOT READY FOR PRODUCTION — STAGING VERIFIED LOCALLY; BLOCKED ON OWNER CREDENTIALS, AUTH HARDENING, PREVIEW & PRODUCTION APPROVAL`**

---

## 1. Production Website URL Status
- **Configured Canonical URL:** `https://ssgasagency.netlify.app` ([`src/lib/supabase.ts`](src/lib/supabase.ts))
- **Live HTTP Verification (`Invoke-WebRequest -Method Head`):** Returned **HTTP `404 Not Found`** for `/`, `/sw.js`, and `/.env`.
- **Conclusion:** Either `ssgasagency.netlify.app` is not currently mapped/published under that subdomain or Netlify deploy authorization is disconnected. Production HTTP headers cannot be verified on live production until the owner confirms the live Netlify site/deploy preview.

---

## 2. GitHub, Pull Request & CI Workflow Status
- **GitHub Pull Request URL:** **BLOCKED (Not Created Automatically)** — `gh` CLI is not installed and `github-mcp-server` returned `401 Bad credentials`. Owner 1-click compare URL:  
  `https://github.com/Hk191005/Sri-SS-Gas-Agency/compare/main...feature/gas-agency-v2-production-hardening`
- **CI Workflows Configured:**
  - [`.github/workflows/ci.yml`](.github/workflows/ci.yml): Offline PR/feature CI (runs TypeScript, oxlint, Vite build, CSP eval-sink check, offline unit/PDF/reconciliation suites, Playwright 8-viewport & route suites, `npm audit --omit=dev`, `npm audit --audit-level=high`, custom secret scanner, and official Docker `gitleaks`). Previous commit `6c2099a` run passed all 3 jobs: `https://github.com/Hk191005/Sri-SS-Gas-Agency/actions/runs/48290765498`.
  - [`.github/workflows/release-verification-gate.yml`](.github/workflows/release-verification-gate.yml): Separate **Mandatory Release Verification Gate** (`push` to `main`, tags `v*`, GitHub `release`, and `workflow_dispatch`). Uses `PRODUCTION_BUILD_STRICT: 'true'` and runs `node test_db_integration_v2.mjs --require-full-auth` unconditionally (no `if:` skips, no `continue-on-error`).
- **Branch Protection Notice:** GitHub repository branch protection rules requiring passing `CI Quality & Security Gate` + `Mandatory Release Verification Gate` before merging to `main` (and Netlify build hooks restricted until release gate passes) must be enabled in GitHub Settings by the repository owner.

---

## 3. Mandatory Release Gate & Remote Staging Result
- **Mandatory Gate Behavior Verified Locally:** Running `node test_db_integration_v2.mjs --require-full-auth` without staging credentials cleanly returned **exit `2` (`BLOCKED`)**, proving the release gate fails when secrets or test accounts are absent.
- **Remote Staging Investigation (`$0` Subscription Option):** Supabase MCP `get_organization` confirmed organization `Sri SS Gas Agency` (`bxteqwihybesnevaeswa`) is on `plan: "free"` (`tier_free`) with `1` active project (`fvhrydfquqkyyrbahzxh`). Supabase Branching requires Pro (`$25/mo`), whereas Supabase Free Tier allows **1 additional `$0` free-tier project** as an isolated remote staging database. Creating an org project and adding GitHub Secrets (`STAGING_SUPABASE_*` / `STAGING_TEST_*`) requires owner authorization/UI setup.
- **Local Isolated Docker Supabase Staging Run:** Executed `test_db_integration_v2.mjs --require-full-auth` against real local Docker Supabase (`postgres:17.12`, `gotrue:v2.199.0`, `postgrest:v16.6`, `storage-api:v1.103.0`): **`19 PASSED | 0 FAILED`**.

---

## 4. Production Baseline, Schema Drift & Migration Plan (NOT EXECUTED)

No production data or schema was altered. Read-only inspection of `fvhrydfquqkyyrbahzxh` recorded the authoritative pre-release baseline:

### Pre-Migration Production Data Snapshot (`fvhrydfquqkyyrbahzxh`)
- **Customers:** `44` total (`38` active non-deleted, `37` `customer_documents` rows)
- **Sales & Collections:** `77` `purchases` (`₹1,56,500` total gas revenue), `77` `purchase_items`, `75` `payments` (`₹2,05,600`), `43` `deposits` (`42` `given` = `₹56,500`, `1` `held` = `₹1,000`)
- **Supplier Purchases:** `31` `supplier_purchases` (`₹1,46,298.00` total, `₹2,850.00` outstanding), `35` `supplier_purchase_items`, `30` `supplier_payments`
- **Movements & Logs:** `19` `cylinder_movements`, `5` `inventory_opening_balances`, `371` `audit_logs`

### Critical Production Findings Requiring Attention Before Execution
1. **Partially Applied Migration `20261202171501` (`v2_security_search_and_export_hardening`):**
   - `supabase_migrations.schema_migrations` lists `20261202171501` and `pg_trgm` is installed in `extensions`, **but** production is still missing `rate_limit_events`, `supplier-bills` & `expense-receipts` storage buckets, `check_rate_limit`, `search_customers_for_sale`, `prepare_customer_proof_export`, `idx_customers_trgm_*`, and split `audit_logs` immutability policies.
   - **Action Plan:** Do **not** rewrite `schema_migrations`; apply the idempotent DDL inside [`supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql`](supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql) followed by [`supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql) only after owner approval and backups.
2. **Negative Implicit Production Opening Inventory Balances (Require Owner Verification):**
   - Read-only reconciliation of live production records shows cumulative sales exceeding recorded opening stock + confirmed supplier purchases:
     - `4 kg Domestic`: Opening `4` + Supplier In `9` - Sold `18` = **`-5`** (`7` historical returns logged)
     - `12 kg`: Opening `0` + Supplier In `37` - Sold `38` = **`-1`** (`9` historical returns logged)
     - `17 kg`: Opening `1` + Supplier In `20` - Sold `23` = **`-2`** (`3` historical returns logged)
     - `21 kg` / `33 kg Commercial`: `0` / `0`
   - Per non-fabrication rules, **verified physical full, empty, damaged, and customer-held opening counts must be confirmed by the business owner** via Opening Balances before V2 production launch.

---

## 5. Database & Storage Backup Status
- **Production Plan Limitation:** `fvhrydfquqkyyrbahzxh` runs on Supabase `tier_free`, which does **not** provide managed daily cloud backups or Point-in-Time Recovery (PITR).
- **Backup Status:** **BLOCKED on Owner Action.** Before executing Phase 6 migrations, owner must capture:
  1. Full PostgreSQL logical dump (`supabase db dump` / Dashboard SQL dump) covering schema, `public.*`, and `auth.users`.
  2. Full export/download of private objects inside `customer-documents` (`37` rows).

---

## 6. Authentication Security Configuration (`fvhrydfquqkyyrbahzxh`)
Read-only audit via `GET /auth/v1/settings`, SQL `auth.users` / `auth.mfa_factors`, and Supabase Security Advisor:
- `email`: enabled | `anonymous_users`: disabled | `mailer_autoconfirm`: disabled
- **Pending Production Owner Approvals / Actions:**
  1. **Disable Public Signups:** Currently `disable_signup: false` — must be set to `true` in Supabase Auth settings so strangers cannot self-register.
  2. **Leaked Password Protection:** Currently disabled (`auth_leaked_password_protection` Security Advisor warning); enable if supported by plan or confirm plan requirement.
  3. **Administrator TOTP MFA:** Currently `0` enrolled MFA factors for both active admins (`sshk5318@gmail.com` and `selvarajkm33@gmail.com`); enable TOTP MFA cleanly without locking out owner accounts.
  4. **Stale Unconfirmed Non-Admin Account:** `auth.users` ID `680c132d-7789-407f-9fe8-b557eab8c92b` (`email_confirmed: false`, `has_signed_in: false`, created `2026-08-30`) awaits owner authorization to delete/confirm.
  5. **Provider Password Policy & Inactivity Logout:** Client app (`AuthContext.tsx` & `Settings.tsx`) enforces 10+ chars with mixed case & digit and 30-min inactivity logout; configure matching minimum length in Supabase Dashboard.

---

## 7. Final Security & Dependency Audit Summary
- **CSP Eval-Sink Remediation:** Replaced `new Function('specifier', 'return import(specifier)')` in [`src/lib/invoicePdfExport.ts`](src/lib/invoicePdfExport.ts) with CSP-safe `readLocalAssetInNode()` (`/* @vite-ignore */`); verified **`0` `eval`/`new Function` sinks** across `src/`.
- **PWA & Logout Cache Cleanup:** Added Workbox `cleanupOutdatedCaches: true`, `navigateFallbackDenylist`, and `NetworkOnly` rules in [`vite.config.ts`](vite.config.ts); added `sessionStorage.clear()` and non-precache CacheStorage cleanup in [`src/context/AuthContext.tsx`](src/context/AuthContext.tsx) on logout.
- **Production Placeholder Guard:** `vite.config.ts` fails `PRODUCTION_BUILD_STRICT=true` / Netlify `CONTEXT=production` builds with `exit 1` when Supabase URL/key are missing or placeholder; [`src/pages/Login.tsx`](src/pages/Login.tsx) locks sign-in when unconfigured.
- **Dual Secret Scan:**
  - `node scripts/scan-git-secrets.mjs`: **`0` secrets** (`3,114,756` bytes scanned).
  - Official Gitleaks (`ghcr.io/gitleaks/gitleaks:latest git /repo --redact`): **`0` leaks across 31 Git commits**. Uncommitted local scan (`--no-git`) flagged only gitignored `test_production_verification.mjs:186` (`reminder_c1_...` idempotency string literal — verified false positive).
- **Dependencies (`npm audit`):** `0` production vulnerabilities (`npm audit --omit=dev`). `4` moderate dev-only advisories remain strictly inside build-time PWA tooling (`vite-plugin-pwa@1.3.0 -> workbox-build@7.4.1 -> glob@11.1.0 -> minimatch@10.2.6`) with no runtime exposure and no non-breaking upstream patch (`fixAvailable` would downgrade to `vite-plugin-pwa@1.1.0`).

---

## 8. Financial Reconciliation & Verified Test Totals
- **Local Verification Results (post-final code edits):**
  - `npx tsc --noEmit`: `0` errors | `npm run lint` (`oxlint`): `0` errors (`79` warnings) | `npx vite build`: succeeded (`2.20s`, `0` sourcemaps)
  - `node scripts/check-case-paths.mjs`: `0` case mismatches
  - `node test_hardening_verification.mjs --offline`: **`25 PASSED | 0 FAILED`**
  - `node test_v2_verification.mjs --offline`: **`18 PASSED | 0 FAILED`**
  - `node test_bulk_customer_proof_export.mjs`: **`25 PASSED | 0 FAILED`**
  - `node test_reconciliation_v2.mjs`: **`3 PASSED | 0 FAILED`** (`-₹56,000` net cash benchmark, WAC `₹1,100`/`₹4,000`, carry-forward, loan principal separation)
  - `node test_playwright_v2.mjs`: **`16 PASSED | 0 FAILED`**
  - `node test_taste_visual_v2.mjs`: **`39 PASSED | 0 FAILED`** (8 viewports: `320px`–`1920px`)
  - Local Docker Supabase `test_db_integration_v2.mjs --require-full-auth`: **`19 PASSED | 0 FAILED`** (reconciled all 10 live PostgreSQL `get_financial_report_v2()` rupee figures)
- **Production Smoke Tests:** **NOT EXECUTED** (blocked pending owner approval, remote staging preview, Auth hardening, backups, and release).

---

## 9. Rollback Readiness & Release Decision
- **Rollback Readiness:** **VERIFIED** locally on Docker Supabase (`rollback/20261202000002` + `rollback/20261202000001` dropped V2 RPCs cleanly while preserving all populated ledger, deposit, settlement, and expense rows, and clean re-apply maintained exact `7 -> 7` ledger row parity).
- **Final Classification:** **`NOT READY FOR PRODUCTION`** (Local staging & code/security hardening complete; awaiting owner execution of Sections 2, 4, 5, 6 blockers above and explicit release sign-off).
