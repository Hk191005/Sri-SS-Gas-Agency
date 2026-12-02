# SRI SS GAS AGENCY V2.0 — FINANCIAL RECONCILIATION REPORT

**Accounting Currency:** INR (`₹`) | **Timezone:** `Asia/Kolkata` | **Costing Method:** Weighted Average Cost per Cylinder Type

---

## 1. Accounting Principles Implemented

### A. Accrual Income Statement (P&L) vs. Cash Movement
- **Net Sales** = `Gross Sales Revenue` (completed sales in date range; cancelled sales strictly excluded) `−` `Sales Discounts` `−` `Sales Returns`.
- **Cost of Goods Sold (COGS)** = `Sold Quantity × Weighted Average Unit Cost` per configured `cylinder_type_id` derived from confirmed `supplier_purchases` / `supplier_purchase_items` up to `endDate`.
  - **Missing Cost Disclosure:** If any sold cylinder type lacks confirmed supplier purchase cost history, COGS does **not** guess or fall back to retail price or hardcoded numbers; [`src/lib/financeDb.ts`](src/lib/financeDb.ts) and [`src/pages/Reports.tsx`](src/pages/Reports.tsx) surface exact `missing_cost_records` warnings cleanly.
- **Gross Profit** = `Net Sales − COGS`.
- **Operating Expenses** = Sum of Business-classified expenses (`classification = 'business'` AND `is_loan_principal = false`).
- **Net Operating Profit** = `Gross Profit − Operating Expenses`.
- **Excluded from Operating P&L (Tracked Separately):**
  - `personal_expenses` (`classification = 'personal'`, e.g., personal, household, home)
  - `loan_principal_repayments` (`is_loan_principal = true`)
  - `supplier_deposits_refundable` & `customer_deposits_held` (asset/liability security deposits, not revenue/expense)

### B. Balance Sheet & Cash Flow Indicators
- **Customer Outstanding Balances:** Computed from confirmed customer sales minus non-refunded payments (excluding cancelled purchases).
- **Supplier Outstanding Balances:** Sum of `outstanding_amount` strictly across confirmed (`status !== 'cancelled'`) supplier purchases (`Payments.tsx` & `financeDb.ts` fixed to exclude cancelled invoices).
- **Refundable Deposits:**
  - Customer Deposits Held: `amount - refunded_amount - adjusted_amount` across active `deposits`.
  - Supplier Refundable Deposits: Tracked in `supplier_cylinder_deposits` (`deposit_paid - deposit_refunded - deposit_adjusted`).
- **Inventory Valuation:** `Closing Full Stock × Weighted Average Cost` across dynamic cylinder types.
- **Cash Flow:** `Cash Inflows` (customer payments collected in range) vs. `Cash Outflows` (supplier payments + expense payments made in range) = `Net Cash Movement`.

---

## 2. Historical Data Discrepancies Preserved Transparently

During Phase 0 audit of live production tables (`fvhrydfquqkyyrbahzxh`):
- **Historical Negative Implied Full Cylinder Stock** was observed in pre-V2 cumulative records:
  - `4 kg`: `4 (opening) + 9 (supplier purchased) - 17 (sold) = -4`
  - `12 kg`: `0 (opening) + 34 (supplier purchased) - 37 (sold) = -3`
  - `17 kg`: `1 (opening) + 20 (supplier purchased) - 22 (sold) = -1`
- In accordance with **Non-Negotiable Rule #1 & #4**, existing records were **not** altered or fabricated to force zero balances; instead [`src/pages/Cylinders.tsx`](src/pages/Cylinders.tsx) displays an explicit physical reconciliation discrepancy notice whenever closing balance is negative, while supporting authorized opening stock updates (`EditOpeningStockModal`) and audited adjustments (`InventoryAdjustmentModal`).

---

## 3. Code & Formula Fixes Verified

1. Fixed [`roundINR`](src/lib/financeDb.ts#L20) symmetric half-away-from-zero rounding (`-4500.505 -> -4500.51`).
2. Fixed [`src/pages/Payments.tsx`](src/pages/Payments.tsx) net deposit calculation (`amount - refunded_amount - adjusted_amount`), cancelled purchase exclusion from customer purchase totals, and confirmed-only supplier payables.
3. Fixed [`src/lib/db.ts`](src/lib/db.ts) `getDashboardStats()` to compute today's revenue in `Asia/Kolkata`, exclude cancelled sales, and subtract refunded/adjusted deposit settlements.
4. Verified Indian Financial Year (`April 1 – March 31`) and multi-preset date resolution in [`test_v2_verification.mjs`](test_v2_verification.mjs).
