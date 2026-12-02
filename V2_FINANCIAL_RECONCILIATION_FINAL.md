# SRI SS GAS AGENCY V2.0 — FINAL FINANCIAL RECONCILIATION VERIFICATION

**Verification Engine:** [`src/lib/financeDb.ts`](src/lib/financeDb.ts) (`computeFinancialReportFromDatasets`, `roundINR`, `resolveDatePresetRange`) & [`src/lib/db.ts`](src/lib/db.ts) (`computeMonthlyInventoryFromDatasets`)  
**Automated Test Suite:** [`test_reconciliation_v2.mjs`](test_reconciliation_v2.mjs) — **3 PASSED | 0 FAILED**

---

## 1. Phase 22 Controlled Benchmark Scenario Result (PASS)

Executed directly against the real extracted calculation engines using the exact Phase 22 specification:
- Opening full stock: `0`
- Supplier purchase: `100` full cylinders @ `₹1,000` (`₹1,00,000` cost + `₹20,000` refundable supplier deposit = `₹1,20,000` paid, `0` empties returned)
- Customer sales: `60` cylinders @ `₹1,200` (`₹72,000` paid, `60` empty cylinders returned by customers)
- Operating expenses: `₹5,000` paid (Business)
- Personal withdrawal: `₹3,000` paid (Personal)

| Financial / Inventory Metric | Expected | Observed Output (`test_reconciliation_v2.mjs`) | Status |
| --- | --- | --- | --- |
| Net Sales Revenue | `₹72,000` | `72000` | **PASS** |
| Cost of Goods Sold (Weighted Avg) | `₹60,000` | `60000` | **PASS** |
| Gross Profit | `₹12,000` | `12000` | **PASS** |
| Net Operating Profit | `₹7,000` | `7000` | **PASS** |
| Personal Withdrawals | `₹3,000` | `3000` | **PASS** |
| Closing Full Cylinder Stock | `40` | `40` | **PASS** |
| Closing Empty Cylinder Stock | `60` | `60` | **PASS** |
| Remaining Inventory Valuation | `₹40,000` | `40000` | **PASS** |
| Refundable Deposit Asset | `₹20,000` | `20000` | **PASS** |
| Net Cash Movement | `-₹56,000` | `-56000` (`72,000 in - 1,28,000 out`) | **PASS** |

---

## 2. Extended Accounting & Inventory Edge Scenarios Verified (PASS)

1. **Multi-Capacity & Multi-Batch Weighted Average Costing:** `12KG` batches (`10 @ ₹1,000` + `10 @ ₹1,200` → WAC `₹1,100`) and `33KG` (`3 @ ₹4,000`) reconcile COGS (`₹19,000`), inventory valuation (`₹15,000`), customer receivables (`₹6,000`), and supplier payables (`₹10,000`), while strictly excluding cancelled supplier invoices.
2. **Bugs Fixed During Reconciliation Audit:**
   - **SQL `get_financial_report_v2` Net Sales Fix:** Corrected `20261202000002` line 1737–1745 so cancelled sales are excluded cleanly while enforcing the identity `net_sales = gross_sales_revenue - sales_discounts - sales_returns`.
   - **Prior-Period Expense Payment Cash Flow Fix:** Updated [`financeDb.ts`](src/lib/financeDb.ts#L415) so cash outflows include payments made within `[startDate, endDate]` even if the underlying expense invoice was accrued in a prior month.
   - **UI `-0.00` Display Fix:** Fixed [`Reports.tsx`](src/pages/Reports.tsx#L809) so zero returns/discounts display `₹0.00` rather than `₹-0.00`.
3. **Loan Principal, Deposit Cash Refunds, Carry-Forward & Missing Cost Disclosure:**
   - Loan principal repayments (`₹10,000`) excluded from `operating_expenses` (`0`) and included in `cash_outflows`.
   - Cash deposit refunds (`₹2,000`) included in `cash_inflows`.
   - Month N closing stock (`15`) strictly equals Month N+1 opening stock (`15`).
   - Sold cylinder type lacking supplier cost history is disclosed in `missing_cost_records` instead of inventing ₹0 or retail prices.

> **Limitation / Not Tested Live:** Server-side execution of `get_financial_report_v2` RPC and concurrency locking under simultaneous live Postgres transactions remain **BLOCKED** until migrations `20261202000001` & `20261202000002` are applied to an isolated staging database.
