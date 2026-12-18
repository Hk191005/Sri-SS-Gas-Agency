import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { MonthlyInventoryItem, InventoryLedgerEntry } from '../types/database.types';
import {
  getMonthlyInventoryReport,
  getInventoryLedgerHistory,
  getTodayKolkataDate,
} from '../lib/db';
import { CylinderReturnModal } from '../components/cylinders/CylinderReturnModal';
import { EditOpeningStockModal } from '../components/cylinders/EditOpeningStockModal';
import { InventoryAdjustmentModal } from '../components/cylinders/InventoryAdjustmentModal';
import { CutoverReconciliationModal } from '../components/cylinders/CutoverReconciliationModal';
import { PageHeader } from '../components/ui/PageHeader';
import { useDataSync } from '../hooks/useDataSync';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import {
  Database,
  RotateCcw,
  PackageCheck,
  Truck,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  SlidersHorizontal,
  Calendar,
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Wrench,
} from 'lucide-react';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getMonthRange(year: number, monthIndex: number): { start: string; end: string } {
  const m = String(monthIndex + 1).padStart(2, '0');
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    start: `${year}-${m}-01`,
    end: `${year}-${m}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const Cylinders: React.FC = () => {
  const todayStr = getTodayKolkataDate();
  const [initialYear, initialMonth] = useMemo(() => {
    const [y, m] = todayStr.split('-').map((n) => parseInt(n, 10));
    return [y, m - 1];
  }, [todayStr]);

  const [filterMode, setFilterMode] = useState<'monthly' | 'custom'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth);
  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [customStart, setCustomStart] = useState<string>(() => getMonthRange(initialYear, initialMonth).start);
  const [customEnd, setCustomEnd] = useState<string>(todayStr);

  const [items, setItems] = useState<MonthlyInventoryItem[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<InventoryLedgerEntry[]>([]);
  const [dataSource, setDataSource] = useState<'ledger_rpc' | 'computed_fallback'>('ledger_rpc');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [isOpeningStockModalOpen, setIsOpeningStockModalOpen] = useState(false);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [isCutoverModalOpen, setIsCutoverModalOpen] = useState(false);

  const activeRange = useMemo(() => {
    if (filterMode === 'custom') {
      return { start: customStart, end: customEnd };
    }
    return getMonthRange(selectedYear, selectedMonth);
  }, [filterMode, selectedYear, selectedMonth, customStart, customEnd]);

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = initialYear - 2; y <= initialYear + 1; y++) {
      years.push(y);
    }
    return years;
  }, [initialYear]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [report, ledger] = await Promise.all([
        getMonthlyInventoryReport(activeRange.start, activeRange.end),
        getInventoryLedgerHistory({
          startDate: activeRange.start,
          endDate: activeRange.end,
          cylinderTypeId: selectedTypeFilter || undefined,
          limit: 120,
        }),
      ]);
      setItems(report.items);
      setDataSource(report.source);
      setLedgerEntries(ledger);
    } catch (e: any) {
      console.error(e);
      setLoadError(e.message || 'Failed to load cylinder inventory report');
    } finally {
      setLoading(false);
    }
  }, [activeRange.start, activeRange.end, selectedTypeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useDataSync(loadData);

  const negativeDiscrepancies = useMemo(
    () => items.filter((it) => it.closing_full < 0 || it.closing_empty < 0 || it.closing_damaged < 0),
    [items]
  );

  const configuredNamesText = useMemo(
    () => (items.length > 0 ? items.map((i) => i.name).join(', ') : 'all configured cylinder types'),
    [items]
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full min-w-0">
      <PageHeader
        title="Automated Cylinder Inventory & Monthly Ledger"
        subtitle={`Continuous transaction-synchronized stock across ${configuredNamesText}`}
        icon={<Database className="w-5 h-5 text-[#E31B23]" />}
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsOpeningStockModalOpen(true)}
              icon={<SlidersHorizontal className="w-4 h-4 text-[#E31B23]" />}
            >
              Opening Stock
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsAdjustmentModalOpen(true)}
              icon={<Wrench className="w-4 h-4 text-[#E31B23]" />}
            >
              Adjustment
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsCutoverModalOpen(true)}
              icon={<ShieldCheck className="w-4 h-4 text-[#E31B23]" />}
            >
              Cutover Reconcile
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsReturnModalOpen(true)}
              icon={<RotateCcw className="w-4 h-4" />}
            >
              Customer Return
            </Button>
          </>
        }
      />

      {/* Period Selector (Month / Year / Custom Range) */}
      <div className="saas-card bg-white dark:bg-[#171717] p-4 rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterMode('monthly')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black transition-all cursor-pointer ${
              filterMode === 'monthly'
                ? 'bg-[#E31B23] text-white'
                : 'bg-[#F8FAFC] dark:bg-[#1F1F1F] text-[#525252] dark:text-[#D4D4D4] border border-[#E5E5E5] dark:border-[#2A2A2A]'
            }`}
          >
            Monthly Carry-Forward
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('custom')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black transition-all cursor-pointer ${
              filterMode === 'custom'
                ? 'bg-[#E31B23] text-white'
                : 'bg-[#F8FAFC] dark:bg-[#1F1F1F] text-[#525252] dark:text-[#D4D4D4] border border-[#E5E5E5] dark:border-[#2A2A2A]'
            }`}
          >
            Custom Date Range
          </button>
        </div>

        {filterMode === 'monthly' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-[#E31B23]" />
            <select
              aria-label="Select Month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
              className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
            >
              {MONTHS.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>
            <select
              aria-label="Select Year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
              className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
            />
            <span className="text-xs font-bold text-[#737373]">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
            />
          </div>
        )}
      </div>

      {/* Negative Reconciliation Warning (Never Silently Masked) */}
      {!loading && negativeDiscrepancies.length > 0 && (
        <div className="p-4 bg-[#FFFBEB] dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/50 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-black text-[#92400E] dark:text-amber-300">
                Historical Opening Balance Reconciliation Notice
              </h4>
              <p className="text-[#78350F] dark:text-amber-200 font-semibold leading-relaxed">
                The following cylinder types show negative derived closing stock because historical sales recorded before initial supplier bills exceed the current baseline opening stock:{' '}
                {negativeDiscrepancies
                  .map((d) => `${d.name} (Full: ${d.closing_full}, Empty: ${d.closing_empty})`)
                  .join('; ')}
                . Verify physical warehouse stock and record an audited cutover count or missing historical bills.
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIsCutoverModalOpen(true)}
            className="shrink-0"
          >
            Reconcile Physical Stock
          </Button>
        </div>
      )}

      {loading ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-12 text-center rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] text-xs font-semibold text-[#737373]">
          Calculating date-bounded cylinder inventory & carry-forward balances...
        </div>
      ) : loadError ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-8 text-center rounded-2xl border border-red-200 dark:border-red-900/50">
          <EmptyState
            title="Failed to load cylinder inventory"
            description={loadError}
            icon={<AlertTriangle className="w-6 h-6 text-red-500" />}
            action={
              <Button variant="primary" size="sm" onClick={loadData}>
                Retry Loading
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {/* Live Cylinder Stock Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {items.map((stock, idx) => (
              <div
                key={stock.cylinder_type_id}
                className={`saas-card bg-white dark:bg-[#171717] p-5 rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs space-y-3.5 animate-card-enter stagger-${(idx % 4) + 1}`}
              >
                <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
                  <div>
                    <span className="text-sm font-black text-[#171717] dark:text-white block">
                      {stock.name}
                    </span>
                    <span className="text-[10px] font-bold text-[#737373]">
                      Open: {stock.opening_full} Full · {stock.opening_empty} Empty
                    </span>
                  </div>
                  <span className="text-xs font-black px-2 py-1 rounded-lg bg-[#FAFAFA] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A]">
                    {stock.weight_kg} kg
                  </span>
                </div>

                <div className="space-y-2 text-xs font-bold">
                  <div
                    className={`flex items-center justify-between p-2.5 rounded-xl border ${
                      stock.closing_full <= 0
                        ? 'bg-[#FFF1F2] dark:bg-red-950/30 text-[#DC2626] border-[#FFD6D8] dark:border-red-900/40'
                        : stock.closing_full <= 5
                        ? 'bg-[#FFFBEB] dark:bg-amber-950/30 text-[#D97706] border-amber-200/60 dark:border-amber-900/40'
                        : 'bg-[#F0FDF4] dark:bg-emerald-950/30 text-[#16A34A] border-emerald-200/60 dark:border-emerald-900/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <PackageCheck className="w-4 h-4 shrink-0" /> Closing Full
                    </span>
                    <span className="text-sm font-black">{stock.closing_full}</span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-[#FFFBEB] dark:bg-amber-950/20 text-[#D97706] rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                    <span className="flex items-center gap-1.5">
                      <RefreshCw className="w-4 h-4 shrink-0" /> Closing Empty
                    </span>
                    <span className="text-sm font-black">{stock.closing_empty}</span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] text-[#525252] dark:text-[#D4D4D4] rounded-xl border border-[#E5E5E5] dark:border-[#2A2A2A]">
                    <span className="flex items-center gap-1.5">
                      <Database className="w-4 h-4 shrink-0" /> With Customers
                    </span>
                    <span className="text-sm font-black">{stock.closing_customer_held}</span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-[#FFF1F2] dark:bg-red-950/20 text-[#C9151C] dark:text-red-400 rounded-xl border border-[#FFD6D8] dark:border-red-900/40">
                    <span className="flex items-center gap-1.5">
                      <Truck className="w-4 h-4 shrink-0" /> In Delivery / Pending Sup.
                    </span>
                    <span className="text-sm font-black">
                      {stock.in_delivery_qty} / {stock.pending_supplier_returns}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Monthly Carry-Forward Reconciliation Register */}
          <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F1F1F1] dark:border-[#262626] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-[#171717] dark:text-white">
                  Period Stock Reconciliation ({activeRange.start} to {activeRange.end})
                </h3>
                <p className="text-[11px] font-semibold text-[#737373]">
                  Closing balances carry forward automatically as the next month&apos;s opening stock.
                </p>
              </div>
              <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg bg-[#FAFAFA] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] text-[#525252] dark:text-[#A3A3A3]">
                Source: {dataSource === 'ledger_rpc' ? 'Inventory Ledger RPC' : 'Computed Date Ledger'}
              </span>
            </div>

            <div className="overflow-x-auto w-full">
              <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E5E5] dark:border-[#2A2A2A] font-extrabold text-[#525252] dark:text-[#D4D4D4]">
                    <th className="py-3 px-4">Cylinder Type</th>
                    <th className="py-3 px-3 text-right">Open Full</th>
                    <th className="py-3 px-3 text-right">Open Empty</th>
                    <th className="py-3 px-3 text-right text-[#16A34A]">+ Full In</th>
                    <th className="py-3 px-3 text-right text-[#DC2626]">- Full Sold</th>
                    <th className="py-3 px-3 text-right text-[#16A34A]">+ Cust Empty</th>
                    <th className="py-3 px-3 text-right text-[#D97706]">- Sup Return</th>
                    <th className="py-3 px-3 text-right">Damaged</th>
                    <th className="py-3 px-3 text-right">Close Full</th>
                    <th className="py-3 px-3 text-right">Close Empty</th>
                    <th className="py-3 px-4 text-right">Pending Sup. Ret</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626] font-semibold">
                  {items.map((row) => (
                    <tr key={row.cylinder_type_id} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]">
                      <td className="py-3 px-4 font-black text-[#171717] dark:text-white">{row.name}</td>
                      <td className="py-3 px-3 text-right font-mono">{row.opening_full}</td>
                      <td className="py-3 px-3 text-right font-mono">{row.opening_empty}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#16A34A]">+{row.full_received}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#DC2626]">-{row.full_sold}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#16A34A]">+{row.empty_from_customers}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#D97706]">-{row.empty_to_suppliers}</td>
                      <td className="py-3 px-3 text-right font-mono">{row.closing_damaged}</td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-black ${
                          row.closing_full < 0 ? 'text-[#DC2626]' : 'text-[#171717] dark:text-white'
                        }`}
                      >
                        {row.closing_full}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black">{row.closing_empty}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#D97706]">
                        {row.pending_supplier_returns}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inventory Movement Ledger */}
          <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F1F1F1] dark:border-[#262626] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#E31B23]" />
                <h3 className="text-sm font-black text-[#171717] dark:text-white">
                  Inventory Movement Ledger ({ledgerEntries.length} entries in range)
                </h3>
              </div>
              <select
                value={selectedTypeFilter}
                onChange={(e) => setSelectedTypeFilter(e.target.value)}
                aria-label="Filter ledger by cylinder type"
                className="px-3 py-1.5 min-h-[36px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
              >
                <option value="">All Cylinder Types</option>
                {items.map((it) => (
                  <option key={it.cylinder_type_id} value={it.cylinder_type_id}>
                    {it.name}
                  </option>
                ))}
              </select>
            </div>

            {ledgerEntries.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-[#737373]">
                No inventory movements recorded in {activeRange.start} to {activeRange.end}.
              </div>
            ) : (
              <div className="overflow-x-auto w-full">
                <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E5E5] dark:border-[#2A2A2A] font-extrabold text-[#525252] dark:text-[#D4D4D4]">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Ref</th>
                      <th className="py-3 px-4">Cylinder Type</th>
                      <th className="py-3 px-4">Movement</th>
                      <th className="py-3 px-3 text-right">Full Δ</th>
                      <th className="py-3 px-3 text-right">Empty Δ</th>
                      <th className="py-3 px-4">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626] font-semibold">
                    {ledgerEntries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]">
                        <td className="py-2.5 px-4 font-mono">{entry.transaction_date}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-[#171717] dark:text-white">
                          {entry.transaction_ref}
                        </td>
                        <td className="py-2.5 px-4">{entry.cylinder_type?.name || '-'}</td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F1F5F9] dark:bg-[#262626] text-[10px] font-bold uppercase">
                            {entry.full_qty_delta > 0 || entry.empty_qty_delta > 0 ? (
                              <ArrowDownLeft className="w-3 h-3 text-[#16A34A]" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3 text-[#E31B23]" />
                            )}
                            {entry.movement_type.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-black ${
                            entry.full_qty_delta > 0
                              ? 'text-[#16A34A]'
                              : entry.full_qty_delta < 0
                              ? 'text-[#DC2626]'
                              : 'text-[#737373]'
                          }`}
                        >
                          {entry.full_qty_delta > 0 ? `+${entry.full_qty_delta}` : entry.full_qty_delta}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-black ${
                            entry.empty_qty_delta > 0
                              ? 'text-[#16A34A]'
                              : entry.empty_qty_delta < 0
                              ? 'text-[#D97706]'
                              : 'text-[#737373]'
                          }`}
                        >
                          {entry.empty_qty_delta > 0 ? `+${entry.empty_qty_delta}` : entry.empty_qty_delta}
                        </td>
                        <td className="py-2.5 px-4 text-[#737373] truncate max-w-xs">{entry.notes || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Safety & Compliance Card */}
      <div className="saas-card bg-white dark:bg-[#171717] text-[#171717] dark:text-[#F5F5F5] p-6 rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] flex items-start gap-4 shadow-xs">
        <ShieldCheck className="w-8 h-8 text-[#16A34A] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="text-sm font-black text-[#171717] dark:text-white">
            Sri SS Gas Agency — Safety & Inventory Integrity Standards
          </h3>
          <p className="text-xs font-semibold text-[#525252] dark:text-[#D4D4D4] leading-relaxed">
            All configured cylinder types ({configuredNamesText}) are synchronized atomically across supplier purchases, customer sales, returns, cancellations, and approved adjustments.
          </p>
        </div>
      </div>

      <CylinderReturnModal
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        onSuccess={loadData}
      />

      <EditOpeningStockModal
        isOpen={isOpeningStockModalOpen}
        onClose={() => setIsOpeningStockModalOpen(false)}
        onSuccess={loadData}
      />

      <InventoryAdjustmentModal
        isOpen={isAdjustmentModalOpen}
        onClose={() => setIsAdjustmentModalOpen(false)}
        onSuccess={loadData}
      />

      <CutoverReconciliationModal
        isOpen={isCutoverModalOpen}
        onClose={() => setIsCutoverModalOpen(false)}
        onSuccess={loadData}
        currentItems={items}
      />
    </div>
  );
};
