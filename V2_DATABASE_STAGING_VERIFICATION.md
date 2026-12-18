# SRI SS GAS AGENCY V2.0 — DATABASE STAGING & MIGRATION VERIFICATION

**Supabase Project Inspected:** `fvhrydfquqkyyrbahzxh` (`SRI SS GAS AGENCY`, Postgres `17.11.0.003`, `ap-south-1`)  
**Staging Environment Status:** **BLOCKED — Isolated Staging Database / Supabase Branch Unavailable**

---

## 1. Staging Availability Check (Verified via Supabase MCP)

- `list_branches(fvhrydfquqkyyrbahzxh)` returned `{"branches": []}`.
- `list_projects()` confirmed only **1** Supabase project exists in organization `bxteqwihybesnevaeswa` (`fvhrydfquqkyyrbahzxh` — live production).
- Following non-negotiable staging isolation rules (**never silently substitute production for staging**, **never run destructive or write tests against live production**), V2 schema migrations were **not** applied to production, and rollback testing in an isolated staging DB is **BLOCKED** pending provisioning of an isolated staging Supabase project or Supabase Branching plan.

---

## 2. Live Schema & Migration History Audit (`fvhrydfquqkyyrbahzxh`)

Direct `pg_catalog` / `information_schema` inspection revealed exact live state (not trusting `supabase_migrations` blindly):

| Component | Expected (V2) | Live DB State (`fvhrydfquqkyyrbahzxh`) | Status |
| --- | --- | --- | --- |
| `pg_trgm` extension | Installed in `extensions` | Present (`["uuid-ossp", "pgcrypto", "pg_trgm"]`) | **PASS** |
| `supabase_migrations` history | Matches actual DDL | Lists `20261202171501` (`v2_security_search_and_export_hardening`), but only `pg_trgm` was applied | **DRIFT DETECTED (Documented)** |
| `idx_customers_trgm_*` (7 GIN indexes) | 7 indexes on `public.customers` | Not yet created (`null`) | **BLOCKED (Pending Staging/Prod Migration)** |
| V2 Tables (`inventory_ledger`, `expenses`, `expense_payments`, `supplier_cylinder_deposits`, `supplier_deposit_settlements`, `rate_limit_events`) | 6 new additive tables | Not yet created (`null`) | **BLOCKED (Pending Staging/Prod Migration)** |
| V2 RPCs (`create_sale_transaction_v2`, `cancel_sale_transaction_v2`, `create_supplier_purchase_v2`, `record_supplier_empty_return_v2`, `add_supplier_payment_v2`, `create_expense_v2`, `get_financial_report_v2`, `get_monthly_inventory_report`, `search_customers_for_sale`, `prepare_customer_proof_export`, `check_rate_limit`, etc.) | 13 new/updated RPCs | Only legacy `is_admin` + `update_supplier_purchase` present | **BLOCKED (Pending Staging/Prod Migration)** |
| `public.update_supplier_purchase` | Uses `GREATEST(0, ...)` | Still uses `GREATER(0, ...)` (`has_greater_typo: true`) | **PENDING FIX (in `20261202000001`)** |
| Storage Buckets (`customer-documents`, `supplier-bills`, `expense-receipts`) | All 3 private (10 MB limit) | Only `customer-documents` exists (`public: false`, 10 MB); `supplier-bills` & `expense-receipts` absent | **BLOCKED (Pending `20261202000001`)** |
| Existing Constraints & RLS | Enforced on all 23 V1 tables | `rls_enabled: true` on all 23 `public` tables; `25` FKs, `8` unique constraints, `28` check constraints verified | **PASS (Existing Production Untouched)** |

---

## 3. SQL Static Verification & Backup/Rollback Readiness

1. Fixed SQL P&L formula bug discovered during Phase 16/22 inspection in [`20261202000002_v2_inventory_supplier_expenses_and_finance.sql`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql) lines 1737–1745: `v_net_sales` now excludes cancelled rows directly while preserving the identity `v_net_sales = v_gross_sales - v_sales_discounts - v_sales_returns`.
2. Verified both non-destructive rollback scripts in [`supabase/migrations/rollback/`](supabase/migrations/rollback/20261202000002_rollback_inventory_supplier_expenses_and_finance.sql) drop only V2 RPCs/indexes/empty V2 tables and never touch populated production tables or storage objects.
3. Production database records (`customers: 44`, `customer_documents: 37`, `purchases: 74`, `payments: 72`, `deposits: 43`, `supplier_purchases: 29`, `audit_logs: 353`) remain 100% intact.

### Required User Action
1. Provision an isolated Supabase staging project/branch (or schedule a maintenance window after taking a Supabase backup snapshot).
2. Apply [`20261202000001`](supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql) then [`20261202000002`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql).
3. Verify `has_greater_typo = false`, all 6 V2 tables exist, `supplier-bills` & `expense-receipts` buckets exist, and test rollback scripts on staging before production promotion.
