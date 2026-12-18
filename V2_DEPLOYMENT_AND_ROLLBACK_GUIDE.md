# SRI SS GAS AGENCY V2.0 — DEPLOYMENT & ROLLBACK GUIDE

**Release Branch:** `feature/gas-agency-v2-production-hardening`  
**Target Host:** Netlify (`https://ssgasagency.netlify.app`) + Supabase (`fvhrydfquqkyyrbahzxh`, `ap-south-1`)

---

## 1. Pre-Deployment Checklist (Required Order)

### Step 1: Database Snapshot & Backup (Mandatory Before Schema Changes)
1. Open **Supabase Dashboard → Database → Backups** and trigger/verify a fresh point-in-time snapshot before running V2 migrations.
2. Record baseline row counts (`customers`, `purchases`, `payments`, `deposits`, `supplier_purchases`, `cylinder_movements`) to confirm non-destructive parity afterward.

### Step 2: Apply V2 Database Migrations in Order
Run via Supabase SQL Editor or linked `supabase db push` in **exact order**:
1. [`supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql`](supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql)
2. [`supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql)

Verify post-migration:
- `inventory_ledger` is populated idempotently from historical confirmed supplier purchases, completed sales, and movements.
- Storage buckets `supplier-bills` and `expense-receipts` exist as **private** (`public = false`) with 10 MB limits.
- Run `node test_hardening_verification.mjs` and `node test_v2_verification.mjs` against target Supabase URL/anon key.

### Step 3: Supabase Auth & Dashboard Hardening
1. Go to **Authentication → Providers / Password Security** and enable **Leaked Password Protection**.
2. Inspect **Authentication → Users** for unconfirmed accounts (such as `sri***@gmail.com`) and remove any unused account if unintended.
3. Confirm **Disable Public Signups** if only authorized agency administrators should hold accounts.

### Step 4: Staging Deploy Preview & QA Verification
1. Push `feature/gas-agency-v2-production-hardening` to GitHub and open a Pull Request into `main`:
   ```bash
   git push -u origin feature/gas-agency-v2-production-hardening
   ```
2. On Netlify **Deploy Preview**:
   - Confirm Netlify applies [`netlify.toml`](netlify.toml) headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`).
   - Log in as an authorized administrator and execute end-to-end smoke checks across Customers PDF Export, Searchable Sales Selector, Cylinder Inventory Ledger, Supplier Purchases/Deposits, `/expenses`, and `/reports`.
3. Only after Staging QA sign-off, merge the PR into `main` to deploy to `https://ssgasagency.netlify.app`.

---

## 2. Rollback Procedures

### Application Rollback (Netlify / Git)
1. **Instant Production Rollback (Netlify UI):** Deploys → Select previous verified V1 deploy → **Publish deploy** (takes seconds, zero data impact).
2. **Git Revert:** Revert the V2 merge commit on `main` (`git revert -m 1 <merge-commit>`) without force-pushing history.

### Database Rollback (Non-Destructive)
If V2 database RPCs or schema objects must be removed:
1. Run [`supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql) first (drops V2 functions; drops newly added V2 tables **only if empty** so any newly recorded expenses/settlements are never accidentally destroyed).
2. Run [`supabase/migrations/rollback/20261202000001_rollback_security_search_and_export_hardening.sql`](supabase/migrations/rollback/20261202000001_rollback_security_search_and_export_hardening.sql) second (preserves `supplier-bills` & `expense-receipts` storage buckets and audit history).
3. Restore from the pre-deployment Supabase backup snapshot only if explicit point-in-time recovery is needed and approved by the business owner.
