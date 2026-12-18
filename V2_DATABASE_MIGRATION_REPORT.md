# SRI SS GAS AGENCY V2.0 — DATABASE MIGRATION REPORT

**Target Database:** Supabase PostgreSQL 17 (`fvhrydfquqkyyrbahzxh`, `ap-south-1`)  
**Migration Strategy:** Strictly additive, idempotent, non-destructive (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`).

---

## 1. Migration Execution Status

| Artifact | Status on Disk | Status on Live DB (`fvhrydfquqkyyrbahzxh`) | Notes |
| --- | --- | --- | --- |
| `pg_trgm` extension (`extensions.gin_trgm_ops`) | Referenced in `20261202000001` | **Applied** | Verified `CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions` |
| [`supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql`](supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql) | Created | **Pending Admin Execution** | Auto-cancelled by MCP client confirmation gate; ready for reviewed execution |
| [`supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql) | Created | **Pending Admin Execution** | Auto-cancelled by MCP client confirmation gate; frontend includes safe fallbacks |
| [`supabase/migrations/rollback/20261202000001_rollback_security_search_and_export_hardening.sql`](supabase/migrations/rollback/20261202000001_rollback_security_search_and_export_hardening.sql) | Created | N/A | Non-destructive rollback script |
| [`supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql) | Created | N/A | Drops V2 RPCs & only drops V2 tables if empty (preserves any populated rows) |

> **Backward Compatibility:** Frontend services (`src/lib/db.ts`, `src/lib/supplierDb.ts`, `src/lib/expenseDb.ts`, `src/lib/financeDb.ts`, `src/lib/customerProofsPdfExport.ts`) detect missing V2 tables (`42P01`) or V2 RPCs cleanly and fall back without breaking existing V1 workflows while surfacing clear migration-pending notices on new V2 tables (`expenses`, `supplier_cylinder_deposits`).

---

## 2. Schema & Function Inventory

### Migration `20261202000001_v2_security_search_and_export_hardening.sql`
1. **Audit Immutability & RLS**: Enforces append-only `public.audit_logs` policies (`Admin select audit_logs`, `Admin insert audit_logs`) without client-side `UPDATE`/`DELETE`.
2. **Server-Side Rate Limiting**: Creates `public.rate_limit_events` + `public.check_rate_limit(p_action, p_max_requests, p_window_seconds)` (`SECURITY DEFINER`, `is_admin()` guarded).
3. **Private Storage Buckets**: Provisions `supplier-bills` and `expense-receipts` private buckets (10 MB limit, PDF/JPEG/PNG/WebP MIME allowlist) with admin-only RLS policies on `storage.objects`.
4. **Supplier Update SQL Bug Fix**: Repairs `public.update_supplier_purchase` replacing broken `GREATER(0, ...)` with `GREATEST(0, ...)`.
5. **Search Indexing & RPCs**: Adds 7 `pg_trgm` GIN indexes (`idx_customers_trgm_name`, `code`, `phone`, `company`, `area1`, `street`, `city`), `public.search_customers_for_sale(...)` (paginated server-side selector), and `public.prepare_customer_proof_export(uuid[])`.

### Migration `20261202000002_v2_inventory_supplier_expenses_and_finance.sql`
1. **Inventory Ledger & Carry-Forward**: Extends `public.inventory_opening_balances` (`opening_empty_quantity`, `opening_damaged_quantity`, `opening_customer_held_quantity`, `effective_date`), creates `public.inventory_ledger` + idempotent historical backfill from confirmed supplier purchases, completed sales, and manual movements, plus RPCs `get_monthly_inventory_report`, `record_cylinder_return_v2`, and `record_inventory_adjustment_v2`.
2. **Sale & Supplier Atomicity + Reversals**: Extends `public.purchases` (`status`, `discount_amount`, `return_amount`, `tax_amount`, `idempotency_key`, `cancelled_at`, `cancel_reason`), `public.supplier_purchases` (`discount_amount`, `additional_charges`, `deposit_total`, `empty_returned_qty`, `empty_unreturned_qty`, `payment_method`, `payment_status`, `idempotency_key`), `public.supplier_purchase_items`, and creates `public.supplier_cylinder_deposits` + `public.supplier_deposit_settlements`. Implements atomic RPCs: `create_sale_transaction_v2`, `cancel_sale_transaction_v2`, `create_supplier_purchase_v2`, `record_supplier_empty_return_v2`, `add_supplier_payment_v2`, and `cancel_supplier_purchase`.
3. **Personal & Business Expenses + Financial Engine**: Creates `public.expenses`, `public.expense_payments`, `public.generate_expense_code()`, `public.create_expense_v2`, and `public.get_financial_report_v2`.

---

## 3. Baseline Live Data Preservation Check

Existing production row counts confirmed untouched:
- `customers`: 44 | `customer_documents`: 37 | `purchases`: 74 | `payments`: 72 | `deposits`: 43
- `supplier_purchases`: 29 | `supplier_companies`: 3 | `cylinder_types`: 5 | `audit_logs`: 353
- Zero `DROP TABLE`, `TRUNCATE`, or production record deletions executed.
