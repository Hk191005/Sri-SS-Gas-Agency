import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { jsPDF } from 'jspdf';
import {
  getPurchases,
  getPayments,
  getDeposits,
  getCustomers,
  getDeliveries,
  getCylinderTypes,
  isCustomerActive,
} from '../lib/db';
import { getSupplierPurchases } from '../lib/supplierDb';
import { getExpenses } from '../lib/expenseDb';
import {
  getFinancialReport,
  resolveDatePresetRange,
  type DatePreset,
} from '../lib/financeDb';
import { exportPurchaseReportPdf } from '../lib/purchaseReportPdf';
import { AgencyLogo } from '../components/branding/AgencyLogo';
import {
  BarChart3,
  Download,
  FileText,
  Calendar,
  ShoppingBag,
  Users,
  CreditCard,
  Building2,
  Truck,
  AlertCircle,
  TrendingUp,
  AlertTriangle,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import type { Purchase, Customer, CylinderType, FinancialReportSummary, Expense } from '../types/database.types';

export const Reports: React.FC = () => {
  const [reportType, setReportType] = useState<
    'financial' | 'sales' | 'customers' | 'payments' | 'deposits' | 'supplier' | 'deliveries'
  >('financial');
  const [datePreset, setDatePreset] = useState<DatePreset>('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Dimension filters
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [cylinderTypeFilter, setCylinderTypeFilter] = useState('all');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');

  const [allPurchases, setAllPurchases] = useState<Purchase[]>([]);
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [allPayments, setAllPayments] = useState<any[]>([]);
  const [allDeposits, setAllDeposits] = useState<any[]>([]);
  const [allSupplierPurchases, setAllSupplierPurchases] = useState<any[]>([]);
  const [allDeliveries, setAllDeliveries] = useState<any[]>([]);
  const [allExpenses, setAllExpenses] = useState<Expense[]>([]);
  const [cylinderTypes, setCylinderTypes] = useState<CylinderType[]>([]);
  const [financialSummary, setFinancialSummary] = useState<FinancialReportSummary | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const resolvedRange = useMemo(
    () => resolveDatePresetRange(datePreset, customStartDate, customEndDate),
    [datePreset, customStartDate, customEndDate]
  );

  const loadAllData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [purchases, customersRes, payments, deposits, supplierP, deliveries, cTypes, expRes, fin] =
        await Promise.all([
          getPurchases(),
          getCustomers({ limit: 1000 }),
          getPayments(),
          getDeposits(),
          getSupplierPurchases(),
          getDeliveries(),
          getCylinderTypes(),
          getExpenses().catch(() => ({ expenses: [], migrationPending: true })),
          getFinancialReport({
            startDate: resolvedRange.startDate,
            endDate: resolvedRange.endDate,
            supplierName: supplierFilter,
            customerId: customerFilter,
            cylinderTypeId: cylinderTypeFilter,
            expenseCategory: expenseCategoryFilter,
            paymentStatus: paymentStatusFilter,
          }),
        ]);

      setAllPurchases(purchases);
      setAllCustomers(customersRes.customers);
      setAllPayments(payments);
      setAllDeposits(deposits);
      setAllSupplierPurchases(supplierP);
      setAllDeliveries(deliveries);
      setCylinderTypes(cTypes);
      setAllExpenses(expRes.expenses);
      setFinancialSummary(fin);
    } catch (e: any) {
      console.error('Reports load error:', e);
      setLoadError(e.message || 'Failed to load report datasets from database.');
    } finally {
      setLoading(false);
    }
  }, [
    resolvedRange.startDate,
    resolvedRange.endDate,
    supplierFilter,
    customerFilter,
    cylinderTypeFilter,
    expenseCategoryFilter,
    paymentStatusFilter,
  ]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const customerMap = useMemo(() => {
    const map: Record<string, Customer> = {};
    allCustomers.forEach((c) => {
      map[c.id] = c;
    });
    return map;
  }, [allCustomers]);

  const isInRange = (dateStr?: string | null): boolean => {
    if (!dateStr) return false;
    const d = dateStr.slice(0, 10);
    return d >= resolvedRange.startDate && d <= resolvedRange.endDate;
  };

  const filteredPurchases = useMemo(() => {
    return allPurchases.filter((p) => {
      if (!isInRange(p.purchase_date || p.created_at)) return false;
      if (customerFilter !== 'all' && p.customer_id !== customerFilter) return false;
      if (
        cylinderTypeFilter !== 'all' &&
        !(p.items || []).some((it) => it.cylinder_type_id === cylinderTypeFilter)
      ) {
        return false;
      }
      if (paymentStatusFilter !== 'all') {
        const paid = allPayments
          .filter((py) => py.purchase_id === p.id)
          .reduce((s, py) => s + Number(py.amount || 0), 0);
        const st = paid >= p.total_gas_amount ? 'paid' : paid > 0 ? 'partial' : 'pending';
        if (st !== paymentStatusFilter) return false;
      }
      return true;
    });
  }, [allPurchases, allPayments, resolvedRange.startDate, resolvedRange.endDate, customerFilter, cylinderTypeFilter, paymentStatusFilter]);

  const filteredPayments = useMemo(
    () =>
      allPayments.filter(
        (py) =>
          isInRange(py.payment_date || py.created_at) &&
          (customerFilter === 'all' || py.customer_id === customerFilter) &&
          (paymentStatusFilter === 'all' || py.status === paymentStatusFilter)
      ),
    [allPayments, resolvedRange, customerFilter, paymentStatusFilter]
  );

  const filteredDeposits = useMemo(
    () =>
      allDeposits.filter(
        (d) =>
          isInRange(d.transaction_date || d.created_at) &&
          (customerFilter === 'all' || d.customer_id === customerFilter)
      ),
    [allDeposits, resolvedRange, customerFilter]
  );

  const filteredSupplierPurchases = useMemo(
    () =>
      allSupplierPurchases.filter(
        (sp) =>
          isInRange(sp.invoice_date || sp.created_at) &&
          sp.status !== 'cancelled' &&
          (supplierFilter === 'all' || sp.supplier_name.toLowerCase() === supplierFilter.toLowerCase()) &&
          (cylinderTypeFilter === 'all' ||
            (sp.items || []).some((it: any) => it.cylinder_type_id === cylinderTypeFilter))
      ),
    [allSupplierPurchases, resolvedRange, supplierFilter, cylinderTypeFilter]
  );

  const filteredDeliveries = useMemo(
    () =>
      allDeliveries.filter(
        (del) =>
          isInRange(del.delivery_date || del.created_at) &&
          (customerFilter === 'all' || del.customer_id === customerFilter)
      ),
    [allDeliveries, resolvedRange, customerFilter]
  );

  const supplierOptions = useMemo(() => {
    const names = new Set<string>();
    allSupplierPurchases.forEach((sp) => {
      if (sp.supplier_name) names.add(sp.supplier_name);
    });
    return Array.from(names).sort();
  }, [allSupplierPurchases]);

  const expenseCategories = useMemo(() => {
    const cats = new Set<string>();
    allExpenses.forEach((e) => cats.add(e.category));
    return Array.from(cats).sort();
  }, [allExpenses]);

  const currentDataList = useMemo(() => {
    switch (reportType) {
      case 'financial':
        return financialSummary ? [financialSummary] : [];
      case 'sales':
        return filteredPurchases;
      case 'customers':
        return allCustomers;
      case 'payments':
        return filteredPayments;
      case 'deposits':
        return filteredDeposits;
      case 'supplier':
        return filteredSupplierPurchases;
      case 'deliveries':
        return filteredDeliveries;
      default:
        return [];
    }
  }, [
    reportType,
    financialSummary,
    filteredPurchases,
    allCustomers,
    filteredPayments,
    filteredDeposits,
    filteredSupplierPurchases,
    filteredDeliveries,
  ]);

  const handleExportFinancialPdf = () => {
    if (!financialSummary) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let y = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(227, 27, 35);
    doc.text('SRI SS GAS AGENCY — FINANCIAL STATEMENT', 14, y);
    y += 7;
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Period: ${financialSummary.start_date} to ${financialSummary.end_date} (${resolvedRange.label}) · Costing: Weighted Average · Currency: INR`,
      14,
      y
    );
    y += 8;

    const lines: Array<[string, number, boolean?]> = [
      ['1. INCOME STATEMENT (ACCRUAL)', 0, true],
      ['Gross Sales Revenue', financialSummary.gross_sales_revenue],
      ['Less: Sales Discounts', -financialSummary.sales_discounts],
      ['Less: Sales Returns / Cancelled', -financialSummary.sales_returns],
      ['Net Sales', financialSummary.net_sales, true],
      ['Less: Cost of Goods Sold (Weighted Avg)', -financialSummary.cost_of_goods_sold],
      ['Gross Profit', financialSummary.gross_profit, true],
      ['Less: Business Operating Expenses', -financialSummary.operating_expenses],
      ['Net Operating Profit / (Loss)', financialSummary.net_operating_profit, true],
      ['', 0],
      ['2. CASH FLOW & NON-OPERATING ITEMS', 0, true],
      ['Cash Inflows (Collections & Deposit Refunds)', financialSummary.cash_inflows],
      ['Cash Outflows (Suppliers, Expenses & Refunds)', financialSummary.cash_outflows],
      ['Net Cash Movement', financialSummary.net_cash_movement, true],
      ['Personal & Household Withdrawals (Non-Business)', financialSummary.personal_expenses],
      ['Loan Principal Repayments', financialSummary.loan_principal_repayments],
      ['', 0],
      ['3. BALANCE SHEET POSITIONS (AS OF END DATE)', 0, true],
      ['Total Supplier Gas Purchases (Period)', financialSummary.total_supplier_purchases],
      ['Closing Inventory Valuation (Weighted Avg Cost)', financialSummary.inventory_valuation],
      ['Customer Outstanding Receivables', financialSummary.customer_outstanding_balances],
      ['Supplier Outstanding Payables', financialSummary.supplier_outstanding_balances],
      ['Customer Refundable Deposits Held (Liability)', financialSummary.customer_deposits_held],
      ['Supplier Refundable Deposits Receivable (Asset)', financialSummary.supplier_deposits_refundable],
    ];

    doc.setFontSize(9.5);
    for (const [label, amt, bold] of lines) {
      if (!label) {
        y += 4;
        continue;
      }
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setTextColor(bold ? 17 : 70, bold ? 24 : 70, bold ? 39 : 70);
      doc.text(label, 14, y);
      if (!label.startsWith('1.') && !label.startsWith('2.') && !label.startsWith('3.')) {
        doc.text(`INR ${amt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 196, y, {
          align: 'right',
        });
      }
      y += 6.5;
    }

    if (financialSummary.missing_cost_records.length > 0) {
      y += 4;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(180, 83, 9);
      doc.text('Disclosed Historical Cost Limitations (Missing Supplier Purchase Rates):', 14, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      financialSummary.missing_cost_records.forEach((m) => {
        doc.text(`- ${m.cylinder_name}: ${m.qty_sold} units sold without supplier cost history`, 18, y);
        y += 5;
      });
    }

    doc.save(`SRI_SS_GAS_Financial_Report_${financialSummary.start_date}_to_${financialSummary.end_date}.pdf`);
  };

  const handleExportPurchasePDF = async () => {
    if (filteredPurchases.length === 0) return;
    setExportingPdf(true);
    try {
      await exportPurchaseReportPdf(filteredPurchases, {
        periodLabel: resolvedRange.label,
        startDate: resolvedRange.startDate,
        endDate: resolvedRange.endDate,
        generatedBy: 'SRI SS Admin',
        customerMap,
      });
    } catch (err) {
      console.error('Failed to export Purchase Report PDF:', err);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCSV = () => {
    if (currentDataList.length === 0) return;

    let headers: string[] = [];
    let rows: string[][] = [];

    if (reportType === 'financial' && financialSummary) {
      headers = ['Metric', 'Amount (INR)', 'Period Start', 'Period End', 'Method'];
      rows = [
        ['Gross Sales Revenue', String(financialSummary.gross_sales_revenue), financialSummary.start_date, financialSummary.end_date, financialSummary.costing_method],
        ['Sales Discounts', String(financialSummary.sales_discounts), financialSummary.start_date, financialSummary.end_date, 'accrual'],
        ['Sales Returns / Cancelled', String(financialSummary.sales_returns), financialSummary.start_date, financialSummary.end_date, 'accrual'],
        ['Net Sales', String(financialSummary.net_sales), financialSummary.start_date, financialSummary.end_date, 'accrual'],
        ['Total Supplier Purchases (Gas)', String(financialSummary.total_supplier_purchases), financialSummary.start_date, financialSummary.end_date, 'confirmed'],
        ['Cost of Goods Sold', String(financialSummary.cost_of_goods_sold), financialSummary.start_date, financialSummary.end_date, financialSummary.costing_method],
        ['Gross Profit', String(financialSummary.gross_profit), financialSummary.start_date, financialSummary.end_date, financialSummary.costing_method],
        ['Business Operating Expenses', String(financialSummary.operating_expenses), financialSummary.start_date, financialSummary.end_date, 'business_only'],
        ['Net Operating Profit / Loss', String(financialSummary.net_operating_profit), financialSummary.start_date, financialSummary.end_date, 'accrual'],
        ['Personal & Household Withdrawals', String(financialSummary.personal_expenses), financialSummary.start_date, financialSummary.end_date, 'non_operating'],
        ['Loan Principal Repayments', String(financialSummary.loan_principal_repayments), financialSummary.start_date, financialSummary.end_date, 'financing'],
        ['Customer Outstanding Balances', String(financialSummary.customer_outstanding_balances), financialSummary.start_date, financialSummary.end_date, 'receivable'],
        ['Supplier Outstanding Balances', String(financialSummary.supplier_outstanding_balances), financialSummary.start_date, financialSummary.end_date, 'payable'],
        ['Customer Refundable Deposits Held', String(financialSummary.customer_deposits_held), financialSummary.start_date, financialSummary.end_date, 'liability'],
        ['Supplier Refundable Deposits Receivable', String(financialSummary.supplier_deposits_refundable), financialSummary.start_date, financialSummary.end_date, 'asset'],
        ['Inventory Valuation', String(financialSummary.inventory_valuation), financialSummary.start_date, financialSummary.end_date, financialSummary.costing_method],
        ['Cash Inflows', String(financialSummary.cash_inflows), financialSummary.start_date, financialSummary.end_date, 'cash'],
        ['Cash Outflows', String(financialSummary.cash_outflows), financialSummary.start_date, financialSummary.end_date, 'cash'],
        ['Net Cash Movement', String(financialSummary.net_cash_movement), financialSummary.start_date, financialSummary.end_date, 'cash'],
      ];
    } else if (reportType === 'sales') {
      headers = ['#', 'Purchase Code', 'Purchase Date', 'Status', 'Customer Name', 'Customer Code', 'Items Summary', 'Total Amount', 'Notes'];
      rows = filteredPurchases.map((p, idx) => {
        const cust = p.customer || customerMap[p.customer_id];
        const items =
          p.items?.map((it) => `${typeof it.cylinder_type === 'object' ? (it.cylinder_type as any)?.name : 'Cylinder'} x ${it.quantity}`).join('; ') ||
          'Refill';
        return [
          String(idx + 1),
          p.purchase_code,
          p.purchase_date,
          p.status || 'completed',
          cust ? cust.name : 'Unknown Customer',
          cust ? cust.customer_code : '',
          items,
          p.total_gas_amount.toString(),
          p.notes || '',
        ];
      });
    } else if (reportType === 'customers') {
      headers = ['#', 'Customer Code', 'Customer Type', 'Customer Name', 'Company', 'Phone', 'Area', 'City', 'District', 'Pincode', 'Status'];
      rows = allCustomers.map((c, idx) => [
        String(idx + 1),
        c.customer_code,
        c.customer_type,
        c.name,
        c.company_name || '',
        c.phone,
        c.area1 || '',
        c.city || 'Tiruppur',
        c.district || 'Tiruppur',
        c.pincode || '',
        isCustomerActive(c) ? 'Active' : 'Inactive',
      ]);
    } else if (reportType === 'payments') {
      headers = ['#', 'Receipt ID', 'Date', 'Customer Name', 'Payment Method', 'Amount', 'Status'];
      rows = filteredPayments.map((p, idx) => {
        const cust = p.customer || customerMap[p.customer_id];
        return [
          String(idx + 1),
          `RCP-${(p.id || '').slice(0, 8).toUpperCase()}`,
          p.payment_date,
          cust ? cust.name : p.customer_id,
          p.payment_method?.toUpperCase() || 'CASH',
          p.amount.toString(),
          p.status || 'paid',
        ];
      });
    } else if (reportType === 'deposits') {
      headers = ['#', 'Deposit ID', 'Date', 'Customer Name', 'Amount', 'Status', 'Notes'];
      rows = filteredDeposits.map((d, idx) => {
        const cust = d.customer || customerMap[d.customer_id];
        return [
          String(idx + 1),
          `DEP-${(d.id || '').slice(0, 8).toUpperCase()}`,
          d.transaction_date,
          cust ? cust.name : d.customer_id,
          d.amount.toString(),
          d.status,
          d.notes || '',
        ];
      });
    } else if (reportType === 'supplier') {
      headers = ['#', 'Purchase Code', 'Supplier Name', 'Invoice #', 'Invoice Date', 'Gas Total', 'Deposit', 'Total Amount', 'Paid', 'Outstanding'];
      rows = filteredSupplierPurchases.map((sp, idx) => [
        String(idx + 1),
        sp.purchase_code,
        sp.supplier_name,
        sp.invoice_number,
        sp.invoice_date,
        String(Math.max(0, Number(sp.total_amount) - Number(sp.deposit_total || 0))),
        String(sp.deposit_total || 0),
        sp.total_amount.toString(),
        sp.amount_paid.toString(),
        sp.outstanding_amount.toString(),
      ]);
    } else if (reportType === 'deliveries') {
      headers = ['#', 'Delivery Code', 'Date', 'Customer Name', 'Address', 'Status'];
      rows = filteredDeliveries.map((d, idx) => {
        const cust = d.customer || customerMap[d.customer_id];
        return [
          String(idx + 1),
          d.delivery_code,
          d.delivery_date || d.created_at,
          cust ? cust.name : d.customer_id,
          d.delivery_address || '',
          d.status,
        ];
      });
    }

    const safeCsvCell = (cell: unknown): string => {
      let s = String(cell ?? '');
      if (/^[=+@\t\r]|^-(?!\d+(\.\d+)?$)/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csvContent = [
      headers.map(safeCsvCell).join(','),
      ...rows.map((r) => r.map(safeCsvCell).join(',')),
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SRI_SS_GAS_${reportType.toUpperCase()}_${resolvedRange.startDate}_to_${resolvedRange.endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const chartData = useMemo(() => {
    if (!financialSummary) return [];
    return [
      { name: 'Net Sales', Amount: financialSummary.net_sales },
      { name: 'COGS', Amount: financialSummary.cost_of_goods_sold },
      { name: 'Gross Profit', Amount: financialSummary.gross_profit },
      { name: 'OpEx', Amount: financialSummary.operating_expenses },
      { name: 'Net Profit', Amount: financialSummary.net_operating_profit },
      { name: 'Cash In', Amount: financialSummary.cash_inflows },
      { name: 'Cash Out', Amount: financialSummary.cash_outflows },
    ];
  }, [financialSummary]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#171717] dark:text-white tracking-tight flex items-center gap-2.5">
            <BarChart3 className="w-7 h-7 text-[#E31B23]" /> Financial Reporting &amp; Accounting Engine
          </h1>
          <p className="text-xs font-semibold text-[#525252] dark:text-[#D4D4D4] mt-1">
            Accrual Profit &amp; Loss (Weighted Average COGS), Cash Flow, Deposits, Inventory Valuation &amp; Reconciled Registers
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {reportType === 'financial' && (
            <button
              onClick={handleExportFinancialPdf}
              disabled={!financialSummary}
              className="flex items-center justify-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] text-white font-black text-xs px-4 py-2.5 min-h-[44px] rounded-[12px] shadow-[0_6px_18px_rgba(227,27,35,0.2)] transition-all disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Export Financial PDF
            </button>
          )}
          {reportType === 'sales' && (
            <button
              onClick={handleExportPurchasePDF}
              disabled={filteredPurchases.length === 0 || exportingPdf}
              className="flex items-center justify-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] text-white font-black text-xs px-4 py-2.5 min-h-[44px] rounded-[12px] shadow-[0_6px_18px_rgba(227,27,35,0.2)] transition-all disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              {exportingPdf ? 'Generating PDF...' : 'Export Purchase PDF'}
            </button>
          )}

          <button
            onClick={handleExportCSV}
            disabled={currentDataList.length === 0}
            className="flex items-center justify-center gap-2 bg-white dark:bg-[#1F1F1F] hover:bg-[#F5F5F5] dark:hover:bg-[#262626] text-[#171717] dark:text-white border border-[#E5E5E5] dark:border-[#2A2A2A] font-black text-xs px-4 py-2.5 min-h-[44px] rounded-[12px] shadow-xs transition-all disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#737373]" /> Export CSV
          </button>
        </div>
      </div>

      {/* Report Type Selector Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E5E5E5] dark:border-[#2A2A2A] pb-2 overflow-x-auto lg:flex-wrap lg:overflow-visible scrollbar-none text-xs font-black">
        {[
          { id: 'financial', label: 'Financial P&L & Cash Flow', icon: TrendingUp },
          { id: 'sales', label: 'Customer Sales', icon: ShoppingBag },
          { id: 'supplier', label: 'Supplier Purchases', icon: Building2 },
          { id: 'payments', label: 'Payments Collected', icon: CreditCard },
          { id: 'deposits', label: 'Customer Deposits', icon: Wallet },
          { id: 'deliveries', label: 'Deliveries', icon: Truck },
          { id: 'customers', label: 'Customers Registry', icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = reportType === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setReportType(tab.id as any)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-[#E31B23] text-white shadow-xs'
                  : 'bg-white dark:bg-[#171717] text-[#525252] dark:text-[#D4D4D4] border border-[#E5E5E5] dark:border-[#2A2A2A] hover:border-[#E31B23]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Filters Toolbar */}
      <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl space-y-3 text-xs font-bold">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="w-4 h-4 text-[#E31B23]" />
          {(
            [
              ['today', 'Today'],
              ['this_week', 'This Week'],
              ['this_month', 'This Month'],
              ['previous_month', 'Previous Month'],
              ['financial_year', 'Financial Year'],
              ['calendar_year', 'Calendar Year'],
              ['custom', 'Custom Range'],
            ] as Array<[DatePreset, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDatePreset(id)}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg transition-all cursor-pointer ${
                datePreset === id
                  ? 'bg-[#FFF1F2] text-[#E31B23] border border-[#FECDD3]'
                  : 'bg-[#FAFAFA] dark:bg-[#1F1F1F] text-[#525252] dark:text-[#D4D4D4] border border-[#E5E5E5] dark:border-[#2A2A2A]'
              }`}
            >
              {label}
            </button>
          ))}

          {datePreset === 'custom' && (
            <div className="flex items-center gap-2 ml-1">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-lg"
              />
              <span>to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-lg"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
          <select
            aria-label="Filter by Supplier"
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          >
            <option value="all">All Suppliers</option>
            {supplierOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Customer"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          >
            <option value="all">All Customers</option>
            {allCustomers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.customer_code} — {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Cylinder Type"
            value={cylinderTypeFilter}
            onChange={(e) => setCylinderTypeFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          >
            <option value="all">All Cylinder Types</option>
            {cylinderTypes.map((ct) => (
              <option key={ct.id} value={ct.id}>
                {ct.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Expense Category"
            value={expenseCategoryFilter}
            onChange={(e) => setExpenseCategoryFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          >
            <option value="all">All Expense Categories</option>
            {expenseCategories.map((c) => (
              <option key={c} value={c}>
                {c.replace(/_/g, ' ').toUpperCase()}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Payment Status"
            value={paymentStatusFilter}
            onChange={(e) => setPaymentStatusFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          >
            <option value="all">All Payment Statuses</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="pending">Pending</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-12 text-center rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] text-xs font-semibold text-[#737373]">
          Reconciling financial ledger &amp; weighted-average COGS...
        </div>
      ) : loadError ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-8 rounded-2xl border border-red-200 flex items-center gap-3 text-xs font-bold text-[#DC2626]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : reportType === 'financial' && financialSummary ? (
        <div className="space-y-6">
          {/* Missing Historical Cost Disclosure */}
          {financialSummary.missing_cost_records.length > 0 && (
            <div className="p-4 bg-[#FFFBEB] dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/50 rounded-2xl flex items-start gap-3 text-xs">
              <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
              <div>
                <h4 className="font-black text-[#92400E] dark:text-amber-300">
                  Missing Historical Purchase Cost Disclosure (COGS Precision Notice)
                </h4>
                <p className="text-[#78350F] dark:text-amber-200 font-semibold mt-0.5">
                  No historical supplier purchase rates were fabricated. The following sold cylinder types have no recorded confirmed supplier purchase cost up to {financialSummary.end_date}:{' '}
                  {financialSummary.missing_cost_records
                    .map((m) => `${m.cylinder_name} (${m.qty_sold} sold)`)
                    .join(', ')}.
                </p>
              </div>
            </div>
          )}

          {/* Top Financial Statement Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
              <span className="text-[11px] font-extrabold uppercase text-[#737373]">Net Sales Revenue</span>
              <p className="text-2xl font-black text-[#171717] dark:text-white mt-1">
                ₹{financialSummary.net_sales.toLocaleString('en-IN')}
              </p>
              <span className="text-[11px] text-[#737373] block mt-0.5">
                Gross: ₹{financialSummary.gross_sales_revenue.toLocaleString('en-IN')} · Returns/Disc: ₹
                {(financialSummary.sales_returns + financialSummary.sales_discounts).toLocaleString('en-IN')}
              </span>
            </div>

            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
              <span className="text-[11px] font-extrabold uppercase text-[#737373]">Gross Profit (After COGS)</span>
              <p className="text-2xl font-black text-[#16A34A] mt-1">
                ₹{financialSummary.gross_profit.toLocaleString('en-IN')}
              </p>
              <span className="text-[11px] text-[#737373] block mt-0.5">
                COGS (Weighted Avg): ₹{financialSummary.cost_of_goods_sold.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
              <span className="text-[11px] font-extrabold uppercase text-[#737373]">Net Operating Profit / Loss</span>
              <p
                className={`text-2xl font-black mt-1 ${
                  financialSummary.net_operating_profit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                ₹{financialSummary.net_operating_profit.toLocaleString('en-IN')}
              </p>
              <span className="text-[11px] text-[#737373] block mt-0.5">
                Business OpEx: ₹{financialSummary.operating_expenses.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
              <span className="text-[11px] font-extrabold uppercase text-[#737373]">Net Cash Movement</span>
              <p
                className={`text-2xl font-black mt-1 ${
                  financialSummary.net_cash_movement >= 0 ? 'text-[#2563EB]' : 'text-[#DC2626]'
                }`}
              >
                ₹{financialSummary.net_cash_movement.toLocaleString('en-IN')}
              </p>
              <span className="text-[11px] text-[#737373] block mt-0.5">
                In: ₹{financialSummary.cash_inflows.toLocaleString('en-IN')} · Out: ₹
                {financialSummary.cash_outflows.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* Interactive P&L & Cash Flow Chart + Detailed Statements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-5 rounded-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-[#171717] dark:text-white">
                  Profitability &amp; Cash Flow Summary ({resolvedRange.label})
                </h3>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#FAFAFA] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A]">
                  Weighted Average Costing
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="Amount" fill="#E31B23" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-5 rounded-2xl space-y-3 text-xs">
              <h3 className="text-sm font-black text-[#171717] dark:text-white border-b border-[#F1F1F1] dark:border-[#262626] pb-2">
                Reconciled Financial &amp; Balance Sheet Summary
              </h3>
              <div className="space-y-2">
                {[
                  ['Total Sales Revenue (Gross)', financialSummary.gross_sales_revenue],
                  [
                    'Sales Returns & Discounts',
                    financialSummary.sales_returns + financialSummary.sales_discounts > 0
                      ? -(financialSummary.sales_returns + financialSummary.sales_discounts)
                      : 0,
                  ],
                  ['Net Sales', financialSummary.net_sales, true],
                  ['Total Supplier Purchases (Gas, Excl. Deposits)', financialSummary.total_supplier_purchases],
                  ['Cost of Goods Sold (COGS)', financialSummary.cost_of_goods_sold],
                  ['Gross Profit', financialSummary.gross_profit, true],
                  ['Business Operating Expenses', financialSummary.operating_expenses],
                  ['Net Operating Profit / Loss', financialSummary.net_operating_profit, true],
                  ['Personal / Household Withdrawals (Non-Business)', financialSummary.personal_expenses],
                  ['Loan Principal Repayments', financialSummary.loan_principal_repayments],
                  ['Closing Inventory Valuation (Asset)', financialSummary.inventory_valuation],
                  ['Customer Outstanding Balances (Receivable)', financialSummary.customer_outstanding_balances],
                  ['Supplier Outstanding Balances (Payable)', financialSummary.supplier_outstanding_balances],
                  ['Customer Refundable Deposits Held (Liability)', financialSummary.customer_deposits_held],
                  ['Supplier Refundable Deposits (Asset)', financialSummary.supplier_deposits_refundable],
                ].map(([label, amt, bold], idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between py-1 border-b border-[#F5F5F5] dark:border-[#222] ${
                      bold ? 'font-black text-[#171717] dark:text-white' : 'font-semibold text-[#525252] dark:text-[#D4D4D4]'
                    }`}
                  >
                    <span>{label as string}</span>
                    <span className="font-mono">₹{Number(amt).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Operational Registers (Sales, Customers, Payments, Deposits, Supplier, Deliveries) */
        <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F1F1F1] dark:border-[#262626] flex items-center justify-between bg-[#FAFAFA] dark:bg-[#1F1F1F]">
            <div className="flex items-center gap-3">
              <AgencyLogo size="sm" />
              <div>
                <h2 className="text-sm font-black text-[#171717] dark:text-white">
                  {reportType.toUpperCase()} REGISTER — {resolvedRange.label}
                </h2>
                <p className="text-xs font-semibold text-[#737373]">{currentDataList.length} records</p>
              </div>
            </div>
          </div>

          {currentDataList.length === 0 ? (
            <div className="p-10 text-center text-xs font-semibold text-[#737373]">
              No records found for this register in {resolvedRange.startDate} to {resolvedRange.endDate}.
            </div>
          ) : (
            <div className="overflow-x-auto w-full">
              <table className="w-full min-w-[720px] text-left border-collapse text-xs font-semibold">
                <thead>
                  <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E5E5] dark:border-[#2A2A2A] font-extrabold text-[#525252] dark:text-[#D4D4D4]">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Party</th>
                    <th className="py-3 px-4 text-right">Amount / Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626]">
                  {currentDataList.slice(0, 200).map((row: any, idx: number) => {
                    const cust = row.customer || customerMap[row.customer_id];
                    const ref =
                      row.purchase_code ||
                      row.delivery_code ||
                      row.customer_code ||
                      row.invoice_number ||
                      String(row.id || '').slice(0, 8).toUpperCase();
                    const dt = row.purchase_date || row.payment_date || row.transaction_date || row.invoice_date || row.delivery_date || row.created_at?.slice(0, 10) || '-';
                    const party = cust?.name || row.supplier_name || row.name || '-';
                    const amt =
                      row.total_gas_amount ?? row.total_amount ?? row.amount ?? null;
                    return (
                      <tr key={row.id || idx} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]">
                        <td className="py-2.5 px-4 text-[#737373]">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          {row.customer_id && cust ? (
                            <Link to={`/customers/${row.customer_id}`} className="hover:underline text-[#E31B23]">
                              {ref}
                            </Link>
                          ) : (
                            ref
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono">{dt}</td>
                        <td className="py-2.5 px-4 font-bold text-[#171717] dark:text-white">{party}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-black">
                          {amt !== null ? `₹${Number(amt).toLocaleString('en-IN')}` : row.status || (isCustomerActive(row) ? 'Active' : 'Inactive')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
