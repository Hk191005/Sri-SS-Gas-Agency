/**
 * SRI SS GAS AGENCY V2.0 — Financial Reporting & Accounting Engine
 * Enforces accrual P&L separation (Net Sales, Weighted Average COGS, Gross Profit,
 * Operating Expenses, Net Operating Profit) vs Cash Flow, Refundable Deposits,
 * Personal Withdrawals, Loan Principal Repayments, and Inventory Valuation.
 */

import { supabase, isSupabaseConfigured, SupabaseNotConfiguredError } from './supabase';
import { getPurchases, getPayments, getDeposits, getCylinderTypes, getMonthlyInventoryReport, getTodayKolkataDate } from './db';
import { getSupplierPurchases, getSupplierCylinderDeposits } from './supplierDb';
import { getExpenses } from './expenseDb';
import type {
  FinancialReportSummary,
  Purchase,
  Payment,
  Deposit,
  CylinderType,
  SupplierPurchase,
  SupplierCylinderDeposit,
  Expense,
  MonthlyInventoryItem,
} from '../types/database.types';

function assertBackendAccess() {
  if (!isSupabaseConfigured()) {
    throw new SupabaseNotConfiguredError();
  }
}

export function roundINR(val: number): number {
  const num = Number(val) || 0;
  const sign = num < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(num) + Number.EPSILON) * 100)) / 100;
}

export type DatePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'previous_month'
  | 'financial_year'
  | 'calendar_year'
  | 'custom';

export function resolveDatePresetRange(
  preset: DatePreset,
  customStart?: string,
  customEnd?: string
): { startDate: string; endDate: string; label: string } {
  const today = getTodayKolkataDate();
  const [yr, mo, dy] = today.split('-').map((n) => parseInt(n, 10));

  if (preset === 'today') {
    return { startDate: today, endDate: today, label: `Today (${today})` };
  }

  if (preset === 'this_week') {
    const dt = new Date(yr, mo - 1, dy);
    const dayOfWeek = dt.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const mon = new Date(yr, mo - 1, dy + diffToMonday);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { startDate: fmt(mon), endDate: fmt(sun), label: 'This Week' };
  }

  if (preset === 'this_month') {
    const mStr = String(mo).padStart(2, '0');
    const lastDay = new Date(yr, mo, 0).getDate();
    return {
      startDate: `${yr}-${mStr}-01`,
      endDate: `${yr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
      label: new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }

  if (preset === 'previous_month') {
    const prev = new Date(yr, mo - 2, 1);
    const pYr = prev.getFullYear();
    const pMo = prev.getMonth() + 1;
    const mStr = String(pMo).padStart(2, '0');
    const lastDay = new Date(pYr, pMo, 0).getDate();
    return {
      startDate: `${pYr}-${mStr}-01`,
      endDate: `${pYr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
      label: prev.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }

  if (preset === 'financial_year') {
    // Indian Financial Year: April 1 to March 31
    const fyStartYear = mo >= 4 ? yr : yr - 1;
    return {
      startDate: `${fyStartYear}-04-01`,
      endDate: `${fyStartYear + 1}-03-31`,
      label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
    };
  }

  if (preset === 'calendar_year') {
    return {
      startDate: `${yr}-01-01`,
      endDate: `${yr}-12-31`,
      label: `Calendar Year ${yr}`,
    };
  }

  return {
    startDate: customStart || `${yr}-01-01`,
    endDate: customEnd || today,
    label: `${customStart || '...'} to ${customEnd || today}`,
  };
}

export interface FinancialReportFilters {
  startDate: string;
  endDate: string;
  supplierName?: string;
  customerId?: string;
  cylinderTypeId?: string;
  expenseCategory?: string;
  paymentStatus?: string;
}

export interface FinancialReportDatasets {
  filters: FinancialReportFilters;
  purchases: Purchase[];
  payments: Payment[];
  deposits: Deposit[];
  cylinderTypes: CylinderType[];
  suppPurchases: SupplierPurchase[];
  suppDeposits: SupplierCylinderDeposit[];
  expenses: Expense[];
  inventoryItems: MonthlyInventoryItem[];
}

export async function getFinancialReport(filters: FinancialReportFilters): Promise<FinancialReportSummary> {
  assertBackendAccess();

  const hasSubFilters = Boolean(
    (filters.supplierName && filters.supplierName !== 'all') ||
      (filters.customerId && filters.customerId !== 'all') ||
      (filters.cylinderTypeId && filters.cylinderTypeId !== 'all') ||
      (filters.expenseCategory && filters.expenseCategory !== 'all') ||
      (filters.paymentStatus && filters.paymentStatus !== 'all')
  );

  // Fast authoritative DB RPC when running unfiltered period P&L
  if (!hasSubFilters) {
    try {
      const { data, error } = await supabase.rpc('get_financial_report_v2', {
        p_start_date: filters.startDate,
        p_end_date: filters.endDate,
      });
      if (!error && data) {
        return {
          start_date: data.start_date || filters.startDate,
          end_date: data.end_date || filters.endDate,
          costing_method: data.costing_method || 'weighted_average',
          gross_sales_revenue: roundINR(data.gross_sales_revenue),
          sales_discounts: roundINR(data.sales_discounts),
          sales_returns: roundINR(data.sales_returns),
          net_sales: roundINR(data.net_sales),
          total_supplier_purchases: roundINR(data.total_supplier_purchases),
          cost_of_goods_sold: roundINR(data.cost_of_goods_sold),
          gross_profit: roundINR(data.gross_profit),
          operating_expenses: roundINR(data.operating_expenses),
          net_operating_profit: roundINR(data.net_operating_profit),
          personal_expenses: roundINR(data.personal_expenses),
          loan_principal_repayments: roundINR(data.loan_principal_repayments),
          customer_outstanding_balances: roundINR(data.customer_outstanding_balances),
          supplier_outstanding_balances: roundINR(data.supplier_outstanding_balances),
          customer_deposits_held: roundINR(data.customer_deposits_held),
          supplier_deposits_refundable: roundINR(data.supplier_deposits_refundable),
          inventory_valuation: roundINR(data.inventory_valuation),
          cash_inflows: roundINR(data.cash_inflows),
          cash_outflows: roundINR(data.cash_outflows),
          net_cash_movement: roundINR(data.net_cash_movement),
          missing_cost_records: data.missing_cost_records || [],
        };
      }
    } catch {
      // Fallback below when V2 migration is pending or filtered
    }
  }

  const [purchases, payments, deposits, cylinderTypes, suppPurchases, suppDepRes, expRes, invReport] =
    await Promise.all([
      getPurchases(),
      getPayments(),
      getDeposits(),
      getCylinderTypes(),
      getSupplierPurchases(),
      getSupplierCylinderDeposits().catch(() => ({ deposits: [], migrationPending: true })),
      getExpenses().catch(() => ({ expenses: [], migrationPending: true })),
      getMonthlyInventoryReport(filters.startDate, filters.endDate),
    ]);

  return computeFinancialReportFromDatasets({
    filters,
    purchases,
    payments,
    deposits,
    cylinderTypes,
    suppPurchases,
    suppDeposits: suppDepRes.deposits,
    expenses: expRes.expenses,
    inventoryItems: invReport.items,
  });
}

export function computeFinancialReportFromDatasets(input: FinancialReportDatasets): FinancialReportSummary {
  const { filters, purchases, payments, deposits, cylinderTypes, suppPurchases, suppDeposits, expenses, inventoryItems } = input;
  const { startDate, endDate } = filters;

  const matchesCustomer = (cid?: string | null) =>
    !filters.customerId || filters.customerId === 'all' || cid === filters.customerId;
  const matchesSupplier = (sName?: string | null) =>
    !filters.supplierName ||
    filters.supplierName === 'all' ||
    (sName || '').toLowerCase() === filters.supplierName.toLowerCase();
  const matchesCylType = (tid?: string | null) =>
    !filters.cylinderTypeId || filters.cylinderTypeId === 'all' || tid === filters.cylinderTypeId;

  // 1. Weighted Average Cost per cylinder_type_id up to endDate
  const costTotals = new Map<string, { qty: number; totalCost: number }>();
  suppPurchases
    .filter((sp) => sp.status === 'confirmed' && sp.invoice_date <= endDate && matchesSupplier(sp.supplier_name))
    .forEach((sp) => {
      sp.items?.forEach((it) => {
        if (!matchesCylType(it.cylinder_type_id)) return;
        const cur = costTotals.get(it.cylinder_type_id) || { qty: 0, totalCost: 0 };
        cur.qty += Number(it.quantity) || 0;
        cur.totalCost += Number(it.total_price) || Number(it.quantity) * Number(it.unit_price);
        costTotals.set(it.cylinder_type_id, cur);
      });
    });

  const wacMap = new Map<string, number>();
  for (const [tid, agg] of costTotals.entries()) {
    if (agg.qty > 0) {
      wacMap.set(tid, agg.totalCost / agg.qty);
    }
  }

  // 2. Sales Revenue, Discounts, Returns, COGS
  let grossSales = 0;
  let salesDiscounts = 0;
  let salesReturns = 0;
  let netSales = 0;
  const soldQtyByType = new Map<string, number>();

  const periodPurchases = purchases.filter(
    (p) => p.purchase_date >= startDate && p.purchase_date <= endDate && matchesCustomer(p.customer_id)
  );

  for (const p of periodPurchases) {
    if (filters.paymentStatus && filters.paymentStatus !== 'all') {
      const linkedPaid = payments
        .filter((py) => py.purchase_id === p.id)
        .reduce((s, py) => s + Number(py.amount || 0), 0);
      const status = linkedPaid >= p.total_gas_amount ? 'paid' : linkedPaid > 0 ? 'partial' : 'pending';
      if (status !== filters.paymentStatus) continue;
    }

    const matchingItems = (p.items || []).filter((it) => matchesCylType(it.cylinder_type_id));
    if (filters.cylinderTypeId && filters.cylinderTypeId !== 'all' && matchingItems.length === 0) {
      continue;
    }

    const itemSum =
      filters.cylinderTypeId && filters.cylinderTypeId !== 'all'
        ? matchingItems.reduce((s, it) => s + Number(it.total_price || it.quantity * it.unit_price), 0)
        : Number(p.total_gas_amount || 0);

    if (p.status === 'cancelled') {
      const disc = Number(p.discount_amount || 0);
      const retVal = Number(p.return_amount || itemSum);
      grossSales += itemSum + disc;
      salesDiscounts += disc;
      salesReturns += retVal;
    } else {
      const disc = Number(p.discount_amount || 0);
      const partialRet = Number(p.return_amount || 0);
      grossSales += itemSum + disc;
      salesDiscounts += disc;
      salesReturns += partialRet;
      netSales += Math.max(0, itemSum - partialRet);
      matchingItems.forEach((it) => {
        soldQtyByType.set(it.cylinder_type_id, (soldQtyByType.get(it.cylinder_type_id) || 0) + Number(it.quantity || 0));
      });
    }
  }

  let cogs = 0;
  const missingCostRecords: FinancialReportSummary['missing_cost_records'] = [];
  const typeMap = new Map(cylinderTypes.map((t) => [t.id, t]));

  for (const [tid, qty] of soldQtyByType.entries()) {
    const avgCost = wacMap.get(tid);
    if (avgCost === undefined) {
      missingCostRecords.push({
        cylinder_type_id: tid,
        cylinder_name: typeMap.get(tid)?.name || tid,
        qty_sold: qty,
      });
    } else {
      cogs += roundINR(qty * avgCost);
    }
  }

  const grossProfit = roundINR(netSales - cogs);

  // 3. Supplier Gas Purchases (excluding deposits and cancelled)
  const totalSupplierPurchases = roundINR(
    suppPurchases
      .filter((sp) => sp.status === 'confirmed' && sp.invoice_date >= startDate && sp.invoice_date <= endDate && matchesSupplier(sp.supplier_name))
      .reduce((s, sp) => s + Math.max(0, Number(sp.total_amount || 0) - Number(sp.deposit_total || 0)), 0)
  );

  // 4. Operating Expenses vs Personal Expenses vs Loan Principal
  const filteredExpenses = expenses.filter(
    (e) =>
      !e.is_cancelled &&
      e.expense_date >= startDate &&
      e.expense_date <= endDate &&
      (!filters.expenseCategory || filters.expenseCategory === 'all' || e.category === filters.expenseCategory)
  );

  const operatingExpenses = roundINR(
    filteredExpenses
      .filter((e) => e.classification === 'business' && !e.is_loan_principal)
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const personalExpenses = roundINR(
    filteredExpenses
      .filter((e) => e.classification === 'personal')
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const loanPrincipalRepayments = roundINR(
    filteredExpenses
      .filter((e) => e.is_loan_principal)
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  const netOperatingProfit = roundINR(grossProfit - operatingExpenses);

  // 5. Outstanding Balances (as of endDate)
  const totalSalesAllUpToEnd = purchases
    .filter((p) => p.status !== 'cancelled' && p.purchase_date <= endDate && matchesCustomer(p.customer_id))
    .reduce((s, p) => s + Number(p.total_gas_amount || 0), 0);
  const totalPaymentsAllUpToEnd = payments
    .filter((py) => py.payment_date <= endDate && matchesCustomer(py.customer_id))
    .reduce((s, py) => s + Number(py.amount || 0), 0);
  const customerOutstanding = roundINR(Math.max(0, totalSalesAllUpToEnd - totalPaymentsAllUpToEnd));

  const supplierOutstanding = roundINR(
    suppPurchases
      .filter((sp) => sp.status === 'confirmed' && sp.invoice_date <= endDate && matchesSupplier(sp.supplier_name))
      .reduce((s, sp) => s + Number(sp.outstanding_amount || 0), 0)
  );

  // 6. Refundable Deposits
  const customerDepositsHeld = roundINR(
    Math.max(
      0,
      deposits
        .filter((d) => d.transaction_date <= endDate && matchesCustomer(d.customer_id))
        .reduce((s, d) => {
          if (d.status === 'held' || d.status === 'given') return s + Number(d.amount || 0);
          if (d.status === 'refunded' || d.status === 'adjusted') return s - Number(d.amount || 0);
          return s;
        }, 0)
    )
  );

  const supplierDepositsRefundable = roundINR(
    suppDeposits
      .filter((d) => (d.status === 'open' || d.status === 'partially_settled') && d.deposit_date <= endDate && matchesSupplier(d.supplier_name))
      .reduce((s, d) => s + Number(d.outstanding_deposit || 0), 0)
  );

  // 7. Inventory Valuation (closing full qty * weighted avg cost)
  const inventoryValuation = roundINR(
    inventoryItems
      .filter((it) => matchesCylType(it.cylinder_type_id))
      .reduce((s, it) => {
        const wac = wacMap.get(it.cylinder_type_id) ?? 0;
        return s + Math.max(0, it.closing_full) * wac;
      }, 0)
  );

  // 8. Cash Flow (actual inflows & outflows in period)
  const custCashIn = payments
    .filter((py) => py.payment_date >= startDate && py.payment_date <= endDate && matchesCustomer(py.customer_id))
    .reduce((s, py) => s + Number(py.amount || 0), 0);
  const depCashIn = deposits
    .filter((d) => (d.status === 'held' || d.status === 'given') && d.transaction_date >= startDate && d.transaction_date <= endDate && matchesCustomer(d.customer_id))
    .reduce((s, d) => s + Number(d.amount || 0), 0);
  const supDepRefundIn = suppDeposits
    .filter((d) => matchesSupplier(d.supplier_name))
    .flatMap((d) => d.settlements || [])
    .filter((st) => (st.settlement_type === 'cash_refund' || st.settlement_type === 'bank_refund') && st.settlement_date >= startDate && st.settlement_date <= endDate)
    .reduce((s, st) => s + Number(st.settlement_amount || 0), 0);

  const cashInflows = roundINR(custCashIn + depCashIn + supDepRefundIn);

  const supCashOut = suppPurchases
    .filter((sp) => sp.status !== 'cancelled' && matchesSupplier(sp.supplier_name))
    .flatMap((sp) => sp.payments || [])
    .filter((py) => py.payment_date >= startDate && py.payment_date <= endDate)
    .reduce((s, py) => s + Number(py.amount || 0), 0);

  const expCashOut = expenses
    .filter((e) => !e.is_cancelled && (!filters.expenseCategory || filters.expenseCategory === 'all' || e.category === filters.expenseCategory))
    .flatMap((e) => e.payments || [])
    .filter((ep) => ep.payment_date >= startDate && ep.payment_date <= endDate)
    .reduce((s, ep) => s + Number(ep.amount || 0), 0);

  const depCashOut = deposits
    .filter((d) => d.status === 'refunded' && d.transaction_date >= startDate && d.transaction_date <= endDate && matchesCustomer(d.customer_id))
    .reduce((s, d) => s + Number(d.amount || 0), 0);

  const cashOutflows = roundINR(supCashOut + expCashOut + depCashOut);

  return {
    start_date: startDate,
    end_date: endDate,
    costing_method: 'weighted_average',
    gross_sales_revenue: roundINR(grossSales),
    sales_discounts: roundINR(salesDiscounts),
    sales_returns: roundINR(salesReturns),
    net_sales: roundINR(netSales),
    total_supplier_purchases: totalSupplierPurchases,
    cost_of_goods_sold: roundINR(cogs),
    gross_profit: grossProfit,
    operating_expenses: operatingExpenses,
    net_operating_profit: netOperatingProfit,
    personal_expenses: personalExpenses,
    loan_principal_repayments: loanPrincipalRepayments,
    customer_outstanding_balances: customerOutstanding,
    supplier_outstanding_balances: supplierOutstanding,
    customer_deposits_held: customerDepositsHeld,
    supplier_deposits_refundable: supplierDepositsRefundable,
    inventory_valuation: inventoryValuation,
    cash_inflows: cashInflows,
    cash_outflows: cashOutflows,
    net_cash_movement: roundINR(cashInflows - cashOutflows),
    missing_cost_records: missingCostRecords,
  };
}
