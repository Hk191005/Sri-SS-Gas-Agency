# SRI SS GAS AGENCY V2.0 — IMPLEMENTATION REPORT

**Release Target:** V2.0  
**Git Branch:** `feature/gas-agency-v2-production-hardening`  
**Audit Baseline:** `repair/production-hardening` (`177dc58`)  
**Currency / Timezone:** INR (`₹`) / `Asia/Kolkata`

---

## 1. Phase-by-Phase Implemented Architecture

### Phase 0 — Initial System Audit & Branch Isolation
- Created dedicated feature branch `feature/gas-agency-v2-production-hardening`.
- Audited frontend/backend codebase, Supabase schema (`fvhrydfquqkyyrbahzxh`), storage buckets, security/performance advisors, dependencies, and Netlify deployment config.
- Documented baseline findings and non-destructive rollback strategy in [`V2_INITIAL_SYSTEM_AUDIT.md`](V2_INITIAL_SYSTEM_AUDIT.md).

### Phase 1 — Selective Active Customer PDF Export
- **`src/components/customers/ExportCustomerProofPdfModal.tsx`**:
  - Upgraded to a 4-step workflow (`select` → `confirm` → `generating` → `done`).
  - Displays paginated active customer rows (`MODAL_PAGE_SIZE = 12`) with persistent `selectedIds` selection across pagination and filters (`All`, `With Docs`, `Missing Docs`, `Individual`, `Company`, plus search).
  - Clearly separates **Select Current Page** from **Select All Filtered**, **Deselect Filtered**, and **Clear Selection**, displaying live selected customer count.
  - Pre-export confirmation screen verifies selected customers, available proof documents, missing proof documents, and **inaccessible** proof documents before generation.
  - Includes progress bar + **Cancel Export** via `AbortController`/`AbortSignal`.
- **`src/lib/customerProofsPdfExport.ts` & `src/lib/db.ts`**:
  - Added server-side validation hook (`prepare_customer_proof_export` RPC with graceful pre-migration fallback) and customer/document deduplication.
  - Added `verifySelectedCustomersProofAccessibility` using batch short-lived signed URLs (`120s` TTL).
  - Preserves proportional image fit (`calculateFitDimensions`) and adds 2x2 grid rendering on Page 2 for customers with 3–4 proof images while supporting PDF proof documents cleanly.
  - Hardened document uploads (`uploadCustomerDocument`: 10 MB limit, filename sanitization, `validateFileMagicBytes`, `upsert: false`, orphan cleanup on DB insert failure) and `deleteCustomerDocument` fallback (`doc?.storage_path`) without logging document filenames in audit metadata.

### Phase 2 — Searchable Customer Selection in Sales & Cashier Flows
- **`src/components/customers/SearchableCustomerSelect.tsx`** & **`src/lib/db.ts` (`searchCustomersForSale`)**:
  - Replaced full-table `<select>` dropdowns in [`src/components/purchases/AddPurchaseModal.tsx`](src/components/purchases/AddPurchaseModal.tsx), [`src/pages/Billing.tsx`](src/pages/Billing.tsx), [`src/components/cylinders/CylinderReturnModal.tsx`](src/components/cylinders/CylinderReturnModal.tsx), and [`src/components/payments/AddPaymentModal.tsx`](src/components/payments/AddPaymentModal.tsx).
  - Implements debounced search (`250ms`), server-side paginated querying (`PAGE_SIZE = 20`, **Load More**), keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`, `Home`, `End`), Clear selection button, loading/no-results states, active-customer filtering by default, and disambiguation of duplicate names using `customer_code`, `phone`, `company_name`, and address snippet.
  - Removed hardcoded placeholder GSTIN (`33AAAAA0000A1Z5`) and fallback phone (`+91 86672109929`) from [`src/pages/Billing.tsx`](src/pages/Billing.tsx).

### Phase 3 — Automated Transaction-Based Cylinder Inventory
- **Files:** `supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql`, [`src/lib/db.ts`](src/lib/db.ts), [`src/pages/Cylinders.tsx`](src/pages/Cylinders.tsx), [`src/pages/Purchases.tsx`](src/pages/Purchases.tsx), [`src/components/cylinders/InventoryAdjustmentModal.tsx`](src/components/cylinders/InventoryAdjustmentModal.tsx), [`src/components/cylinders/CylinderReturnModal.tsx`](src/components/cylinders/CylinderReturnModal.tsx).
- Implemented `inventory_ledger` table and RPCs (`get_monthly_inventory_report`, `record_cylinder_return_v2`, `record_inventory_adjustment_v2`, `create_sale_transaction_v2`, `cancel_sale_transaction_v2`) tracking configured cylinder types dynamically without hardcoded capacities.
- Supports Month selector, Year selector, Custom Date Range, continuous closing-to-opening stock carry-forward, damaged/customer-held tracking, audit-reasoned manual adjustments, sale cancellation/reversal, and movement ledger inspection.
- Added 20/page pagination and sale cancellation workflow in [`src/pages/Purchases.tsx`](src/pages/Purchases.tsx).

### Phase 4 — Dynamic Supplier Purchase & Deposit Settlement Management
- **Files:** [`src/lib/supplierDb.ts`](src/lib/supplierDb.ts), [`src/pages/SupplierPurchases.tsx`](src/pages/SupplierPurchases.tsx), [`src/lib/supplierExport.ts`](src/lib/supplierExport.ts).
- Removed hardcoded `'SUPERGAS'` default supplier state and placeholders; preserved all historical supplier records.
- Added standalone Add Supplier modal, multi-line purchase creation (`create_supplier_purchase_v2` RPC + client fallback), empty cylinders returned vs. unreturned tracking, refundable deposit calculation, invoice discounts, additional charges, payment method tracking, invoice attachments (`supplier-bills` private bucket), and **Cylinder Deposits & Returns** tab with later empty cylinder return & deposit refund/adjustment settlement modal (`recordSupplierEmptyReturn`).

### Phase 5 — Financial Reporting Engine
- **Files:** [`src/lib/financeDb.ts`](src/lib/financeDb.ts), [`src/pages/Reports.tsx`](src/pages/Reports.tsx), [`src/pages/Payments.tsx`](src/pages/Payments.tsx).
- Implemented Accrual P&L (`Gross Sales`, `Sales Discounts`, `Sales Returns`, `Net Sales`, `Weighted Average COGS`, `Gross Profit`, `Operating Expenses`, `Net Operating Profit`) cleanly separated from `Personal Expenses`, `Loan Principal Repayments`, `Refundable Cylinder Deposits`, and `Cash Inflows / Outflows / Net Cash Movement`.
- Explicitly discloses missing historical cost records (`missing_cost_records`) instead of fabricating unit costs.
- Supports Today, This Week, This Month, Previous Month, Financial Year (Apr 1 – Mar 31), Calendar Year, and Custom date filters plus Supplier, Customer, Cylinder Type, Expense Category, and Payment Status filters, Recharts visualizations, Financial PDF export, and CSV export.

### Phase 6 — Personal & Business Expenses Module
- **Files:** [`src/lib/expenseDb.ts`](src/lib/expenseDb.ts), [`src/pages/Expenses.tsx`](src/pages/Expenses.tsx), [`src/App.tsx`](src/App.tsx), [`src/components/layout/AppLayout.tsx`](src/components/layout/AppLayout.tsx).
- Added `/expenses` route and navigation link with Business vs. Personal classification, categories (`Rent`, `EMI`, `Loan Repayment`, `Pending Dues`, `Electricity`, `Fuel`, `Transportation`, `Salaries`, `Maintenance`, `Business Operating`, `Personal`, `Household`, `Home`, `Custom`), `is_loan_principal` separation flag, duplicate-safe monthly recurring generation (`recurrence_parent_id`), due/overdue tracking, partial payments, and receipt upload (`expense-receipts` private bucket).

### Phase 7 & 8 — Cross-Module Synchronization & UX Hardening
- Added [`src/hooks/useDataSync.ts`](src/hooks/useDataSync.ts) (`srissgas:data-updated` event) replacing `window.location.reload()` in [`src/components/layout/AppLayout.tsx`](src/components/layout/AppLayout.tsx) global quick-action modals, wired into [`src/pages/Dashboard.tsx`](src/pages/Dashboard.tsx) and [`src/pages/Customers.tsx`](src/pages/Customers.tsx).
- Fixed `followup` tab in [`src/pages/Customers.tsx`](src/pages/Customers.tsx) to use `getFollowUpCustomers()`, deduplicated validation in [`src/components/customers/CustomerFormModal.tsx`](src/components/customers/CustomerFormModal.tsx) onto [`src/lib/validation.ts`](src/lib/validation.ts), and removed `user-scalable=no` from [`index.html`](index.html).

### Phase 9, 10, 12 & 13 — Security, Migrations, Performance & CI
- Added [`netlify.toml`](netlify.toml) with strict CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and SPA rewrites.
- Removed exposed admin emails from [`src/pages/Login.tsx`](src/pages/Login.tsx); enforced `>=10` char upper/lower/digit password complexity in [`src/context/AuthContext.tsx`](src/context/AuthContext.tsx) & [`src/pages/ResetPassword.tsx`](src/pages/ResetPassword.tsx).
- Applied non-breaking `npm audit fix` eliminating all critical advisories (`15 -> 5` total advisories; `0` critical runtime advisories).
- Configured explicit Rolldown manual chunk splitting and disabled sourcemaps (`sourcemap: false`) in [`vite.config.ts`](vite.config.ts).
- Added CI gate [`/.github/workflows/ci.yml`](.github/workflows/ci.yml) and non-destructive rollback scripts in `supabase/migrations/rollback/`.
