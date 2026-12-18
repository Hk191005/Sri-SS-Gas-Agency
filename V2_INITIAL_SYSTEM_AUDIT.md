# SRI SS GAS AGENCY V2.0 — INITIAL SYSTEM AUDIT

**Audit Date:** 2026-12-02  
**Branch:** `feature/gas-agency-v2-production-hardening` (branched from `repair/production-hardening` at `177dc58`)  
**Target Environment:** React 19 + Vite 8 + TypeScript 6 + Tailwind CSS v4 + Supabase (PostgreSQL 17, `ap-south-1`) + Netlify (`https://ssgasagency.netlify.app`)

---

## 1. Executive Architecture Summary

- **Frontend:** Single-Page Application (React 19.2.8, React Router 7.18.2, TanStack Query 5.102.8, Recharts 3.10.1, jsPDF 4.2.1, xlsx 0.18.5, Lucide icons). Built via Vite 8.2.2 + `vite-plugin-pwa`.
- **Backend / Database:** Managed Supabase PostgreSQL 17 (`fvhrydfquqkyyrbahzxh`) with Row-Level Security (RLS) enabled across all 23 `public` tables, `is_admin()` helper checking `admin_users` (2 active rows) and `admin_config` (0 rows).
- **Storage:** 1 private bucket (`customer-documents`, 10 MB limit, `image/jpeg`, `image/png`, `application/pdf`). Code in `src/lib/supplierDb.ts` references a `supplier-bills` bucket that does **not** exist in Supabase Storage.
- **Hosting:** Deployed to Netlify (`public/_redirects` has `/* /index.html 200`). Legacy `vercel.json` still exists in repo root, while **no `netlify.toml`** exists to enforce HTTP security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy).
- **Production Data Footprint (Non-PII Counts Verified Live):**
  - `customers`: 44 (39 active, 5 inactive/archived)
  - `customer_documents`: 37
  - `purchases` (customer sales): 74 (₹1,51,500 total gas sales)
  - `payments`: 72 (₹2,00,600 total: ₹1,88,270 linked, ₹12,330 standalone)
  - `deposits`: 43 (₹57,500 held/given, ₹0 refunded/adjusted)
  - `deliveries`: 74 (`delivery_items`: 7)
  - `supplier_purchases`: 29 (26 confirmed, 3 cancelled)
  - `supplier_companies`: 3
  - `cylinder_types`: 5 (`4 kg Domestic`, `12 kg`, `17 kg`, `21 kg`, `33 kg Commercial`)
  - `inventory_opening_balances`: 5
  - `cylinder_movements`: 16
  - `audit_logs`: 353

---

## 2. Prioritized Findings (Root Causes & Classification)

### CRITICAL Findings

1. **[CRIT-01] Missing `netlify.toml` / Security Headers & Content-Security-Policy**
   - **Location:** Project root (`netlify.toml` absent; `index.html`, `vercel.json`)
   - **Root Cause:** Deployment uses `public/_redirects` for SPA routing only, with no HTTP response headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) or cache-control rules for sensitive pages.
   - **Impact:** Missing clickjacking, MIME-sniffing, and XSS defense-in-depth protections in production.

2. **[CRIT-02] Live Database Schema & RPC Drift vs. Repository Migrations**
   - **Location:** `supabase/migrations/20260927000000_...sql`, `20261015000000_...sql`, and live DB `pg_proc` / `supabase_migrations`
   - **Root Cause:** Migrations were partially applied manually; `create_sale_transaction` and `delete_customer_purchase` do **not** exist in live `pg_proc`, while `remove_customer_purchase` exists instead. Furthermore, `public.update_supplier_purchase` in live DB contains a SQL syntax/function bug (`GREATER(0, ...)` instead of `GREATEST(0, ...)`), causing runtime failure when editing supplier purchases.
   - **Impact:** Customer sales fall back silently to non-atomic client-side multi-table inserts (`src/lib/db.ts` L1088–1218), risking partial writes on failure; supplier purchase updates crash at runtime.

3. **[CRIT-03] Unprotected Client-Side Only Financial & Inventory Mutations (Non-Atomic Multi-Table Writes)**
   - **Location:** `src/lib/db.ts` (`createPurchase`, `recordCylinderReturn`), `src/lib/supplierDb.ts` (`createSupplierPurchase`, `addSupplierPayment`)
   - **Root Cause:** `createSupplierPurchase` and `addSupplierPayment` perform sequential client-side `INSERT`/`UPDATE` calls without atomic DB transactions, and compute `outstanding_amount` in browser memory rather than at the database boundary. `addSupplierPayment` does not reject cancelled purchases or overpayments atomically and writes no audit log.
   - **Impact:** Race conditions, duplicate submissions, partial failures leaving inconsistent balances, and client-modifiable totals.

4. **[CRIT-04] Broken / Non-Reconciling Cylinder Inventory & Missing Monthly Ledger**
   - **Location:** `src/lib/db.ts` (`getCylinderStockSummary`, `recordCylinderReturn`), `src/pages/Cylinders.tsx`
   - **Root Cause:** Inventory is derived heuristically from cumulative totals and regex-parsing `cylinder_movements.notes` (`/Returned\s+(\d+)\s+cylinders/i`). `recordCylinderReturn` omits `cylinder_type_id` and cylinder size name from notes, making manual returns invisible to per-size stock summaries. Live DB currently shows negative implicit full stock (`4 kg`: 4+9-17 = -4; `12 kg`: 0+34-37 = -3; `17 kg`: 1+20-22 = -1), masked by `Math.max(0, ...)`. No monthly opening/closing carry-forward or empty/damaged stock ledger exists.
   - **Impact:** Cylinder stock numbers do not reconcile with physical stock; monthly historical inventory cannot be audited.

5. **[CRIT-05] Financial Reporting Misclassification (No COGS, Profit = Sales - Purchases, No Expenses Module)**
   - **Location:** `src/pages/Reports.tsx`, `src/pages/Dashboard.tsx`, `src/pages/Payments.tsx`
   - **Root Cause:** `Reports.tsx` compares gross sales revenue against total `supplier_purchases.total_amount` (even including `cancelled` purchases!) instead of Cost of Goods Sold (COGS) for sold units, has no inventory valuation, no operating/personal expense separation, and no cashflow vs. accrual separation. `Payments.tsx` sums all `deposits` (regardless of refunded/adjusted status) and cancelled supplier payables.
   - **Impact:** Misleading profit/loss and payable figures; no personal vs. business expense tracking.

### HIGH Findings

6. **[HIGH-01] `customer-documents` Storage & `supplier-bills` Missing Bucket**
   - **Location:** `src/lib/supplierDb.ts` L365, `src/lib/db.ts` L947, `src/components/customers/CustomerDocuments.tsx` L157
   - **Root Cause:** `supplier-bills` storage bucket does not exist in Supabase Storage. `uploadCustomerDocument` allows up to 25 MB in JS (`db.ts` L947) while the bucket enforces 10 MB and UI claims 10 MB, and lacks magic-byte / signature verification or safe `Content-Disposition`. Signed URLs use 3600s TTL in `CustomerDocuments` (`db.ts` L908).
   - **Impact:** Supplier invoice file uploads fail; oversized uploads fail cryptically; long-lived signed URLs increase exposure window.

7. **[HIGH-02] Bulk Customer PDF Export Lacks Selective Export, Pre-Export Proof Verification & PDF Document Handling**
   - **Location:** `src/components/customers/ExportCustomerProofPdfModal.tsx`, `src/lib/customerProofsPdfExport.ts`, `src/pages/Customers.tsx`
   - **Root Cause:** Modal exports **all** active customers with no per-customer selection, no cross-page selection state, no pre-export probe of accessible vs. missing vs. inaccessible proof documents, silently truncates customers with >2 documents (`slice(0, 2)`), and fails on PDF-format proof documents.
   - **Impact:** Users cannot selectively export customers; large exports lack cancellation/progress control and fail silently on PDF proofs.

8. **[HIGH-03] Sales Customer Dropdown Loads Flat `<select>` of 500–1000 Rows Without Search**
   - **Location:** `src/components/purchases/AddPurchaseModal.tsx` L54, L205–217; `src/pages/Billing.tsx` L177, L661–672
   - **Root Cause:** Plain HTML `<select>` downloads up to 500/1000 customers up-front, has no search by name/code/phone/business/address, auto-selects the first customer, and doesn't scale cleanly.
   - **Impact:** Slow, error-prone customer selection in sales/billing with risk of billing the wrong customer when names match.

9. **[HIGH-04] Hardcoded Suppliers & Missing Supplier Deposit/Empty-Return Tracking**
   - **Location:** `src/pages/SupplierPurchases.tsx` L101, L201; `src/lib/ocr.ts` L173
   - **Root Cause:** `SUPERGAS` is hardcoded as default supplier state and fallback; supplier purchases do not track empty cylinders returned, unreturned empties, refundable cylinder deposits, discounts, additional charges, or deposit settlements/refunds.
   - **Impact:** Agency cannot track refundable supplier cylinder deposits separately from gas purchases or settle pending empty cylinder obligations.

10. **[HIGH-05] Auth & Dependency Security Gaps**
    - **Location:** Supabase Auth config (`auth_leaked_password_protection` disabled; 3rd unconfirmed `auth.users` account `sri***@gmail.com` present), `src/pages/Login.tsx` L192–204 (exposes admin emails on public login screen), `src/pages/ResetPassword.tsx` / `AuthContext.tsx` (minimum password length 6 instead of 10+ strong policy), `npm audit` (15 vulnerabilities: 1 critical `cross-spawn`, 6 high including `xlsx` with no upstream fix, `vite`, `react-router`, `brace-expansion`, `fast-uri`, `source-map-js`).
    - **Root Cause:** Outdated lockfile/dev tooling, public exposure of admin emails in UI, weak password minimum, and `xlsx` (SheetJS) unpatched prototype pollution/ReDoS advisories.
    - **Impact:** Brute-force/credential stuffing targeting known admin emails; SheetJS (`xlsx`) vulnerability if untrusted workbooks are parsed (currently used only for export, should be migrated/replaced or strictly write-only/CSV-safe).

### MEDIUM Findings

11. **[MED-01] Missing Server-Side / Persistent Rate Limiting & Brute-Force Protection on Expensive Operations**
    - **Location:** Client calls directly to Supabase PostgREST/Storage (`customerProofsPdfExport.ts`, customer search, login).
    - **Root Cause:** Pure SPA architecture talks directly to Supabase without an API gateway/Netlify Edge/Function layer for per-user rate limiting on exports/searches; relies on Supabase Auth built-in rate limits only.
    - **Impact:** Authenticated users (or anon login attempts) are only throttled by Supabase Auth defaults; bulk PDF export / audit logging lacks server-side throttling.

12. **[MED-02] Validation Drift & Legacy Hardcoded Fallbacks**
    - **Location:** `src/components/customers/CustomerFormModal.tsx` L239–276 vs `src/lib/validation.ts`; `src/pages/Billing.tsx` L410–412 (`33AAAAA0000A1Z5`, `+91 86672109929`); `src/pages/Cylinders.tsx` L41, L152 (omits 33 kg in copy).
    - **Root Cause:** Duplicate validation logic in modal; placeholder GSTIN/phone left in Billing defaults; incomplete 33 kg UI copy updates.

13. **[MED-03] `index.html` Viewport Disables Pinch-Zoom & In-Memory Auth State Leaks**
    - **Location:** `index.html` L7 (`user-scalable=no`, `maximum-scale=1.0`), `src/pages/Purchases.tsx` (unpaginated sales list), `src/pages/Customers.tsx` (`followup` tab doesn't filter by due days).

14. **[MED-04] `SECURITY DEFINER` Functions Executable by Any `authenticated` User**
    - **Location:** Supabase Advisor `0029_authenticated_security_definer_function_executable` (8 functions).
    - **Mitigation Status:** All 8 check `public.is_admin()` internally, AND `admin_users` only has 2 active admins, though `auth.users` has a 3rd unconfirmed user. Needs strict `is_admin()` checks on all new RPCs and server-side verification, plus removing unused/unconfirmed `auth.users` or disabling public signups in Supabase Auth dashboard.

### LOW Findings

15. **[LOW-01] 101 `oxlint` Warnings, Dead `vercel.json`, Unused DB Indexes & Root Test PDFs**
    - **Location:** Workspace root contains generated test `.pdf` files and `test_*.mjs` scripts; `oxlint` reports 101 React hook / unused-var warnings; Supabase advisor flags 26 unused indexes (expected due to low traffic / recent migration).

---

## 3. Rollback & Database Backup Strategy

Before executing any V2.0 schema migrations:
1. **Non-Destructive Additive Migrations Only:** All V2.0 migrations will use `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, and `CREATE OR REPLACE FUNCTION` without `DROP TABLE`, `TRUNCATE`, or destructive `DELETE` on production business records.
2. **Pre-Migration Record Snapshot:** Record baseline counts of all 19 populated tables and aggregate financial totals (`purchases`, `payments`, `deposits`, `supplier_purchases`, `supplier_payments`, `inventory_opening_balances`) before applying each migration.
3. **Down-Migration / Rollback SQL:** Every V2.0 migration will have a documented rollback script (dropping only newly created V2 tables/views/functions/columns if rollback is needed) while keeping all V1 production data intact.
4. **Git Branch Isolation:** All code and migration changes stay on `feature/gas-agency-v2-production-hardening` until verified in staging/preview and explicitly approved for merge to `main`.
5. **Production Data Preservation:** Historical negative stock discrepancies (`4 kg: -4`, `12 kg: -3`, `17 kg: -1`) will **not** be silently fabricated; they will be surfaced transparently in reconciliation diagnostics and configurable opening balances.
