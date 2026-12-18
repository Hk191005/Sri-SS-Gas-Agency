import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { Expense, ExpenseClassification, ExpenseRecurrenceType } from '../types/database.types';
import {
  EXPENSE_CATEGORIES,
  getExpenses,
  createExpense,
  recordExpensePayment,
  cancelExpense,
  generateMonthlyRecurringExpenses,
  uploadExpenseReceipt,
} from '../lib/expenseDb';
import { getTodayKolkataDate } from '../lib/db';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { ModalPortal } from '../components/common/ModalPortal';
import { useModalEscape } from '../hooks/useModalEscape';
import { useToast } from '../context/ToastContext';
import {
  Wallet,
  Plus,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  X,
  Building2,
  Home,
  Calendar,
  CreditCard,
  Trash2,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';

export const Expenses: React.FC = () => {
  const todayStr = getTodayKolkataDate();
  const { showSuccess, showError } = useToast();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Filters
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'business' | 'personal'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'pending' | 'overdue'>('all');
  const [monthFilter, setMonthFilter] = useState(todayStr.slice(0, 7));

  // Add Expense Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('rent');
  const [customCategory, setCustomCategory] = useState('');
  const [classification, setClassification] = useState<ExpenseClassification>('business');
  const [isLoanPrincipal, setIsLoanPrincipal] = useState(false);
  const [amount, setAmount] = useState<number | ''>('');
  const [expenseDate, setExpenseDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayStr);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'bank_transfer' | 'card' | 'other'>('bank_transfer');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial' | 'pending'>('paid');
  const [amountPaid, setAmountPaid] = useState<number | ''>('');
  const [recurrenceType, setRecurrenceType] = useState<ExpenseRecurrenceType>('one_time');
  const [description, setDescription] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Payment Modal
  const [payingExpense, setPayingExpense] = useState<Expense | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'bank_transfer' | 'card' | 'other'>('upi');
  const [payDate, setPayDate] = useState(todayStr);
  const [payNotes, setPayNotes] = useState('');

  useModalEscape(isAddOpen, () => setIsAddOpen(false));
  useModalEscape(Boolean(payingExpense), () => setPayingExpense(null));

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await getExpenses();
      setExpenses(res.expenses);
      setMigrationPending(res.migrationPending);
    } catch (e: any) {
      setLoadError(e?.message || 'Failed to load expenses.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCategoryChange = (val: string) => {
    setCategory(val);
    const preset = EXPENSE_CATEGORIES.find((c) => c.value === val);
    if (preset) {
      setClassification(preset.defaultClassification);
    }
    if (val === 'loan_repayment' || val === 'emi') {
      setIsLoanPrincipal(false);
    } else {
      setIsLoanPrincipal(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const resolvedCategory = category === 'custom' ? customCategory.trim() || 'other' : category;
    const numAmount = Number(amount);
    if (!title.trim() || !numAmount || numAmount <= 0) {
      showError('Please enter a valid expense title and positive amount.');
      return;
    }

    setSubmitting(true);
    try {
      let receiptPath: string | undefined;
      if (receiptFile) {
        receiptPath = await uploadExpenseReceipt(receiptFile);
      }
      await createExpense({
        title: title.trim(),
        category: resolvedCategory,
        classification,
        amount: numAmount,
        expense_date: expenseDate,
        due_date: dueDate || undefined,
        payment_date: paymentStatus !== 'pending' ? paymentDate : undefined,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        amount_paid: paymentStatus === 'partial' ? Number(amountPaid || 0) : undefined,
        recurrence_type: recurrenceType,
        is_loan_principal: isLoanPrincipal,
        description: description.trim() || undefined,
        receipt_storage_path: receiptPath,
      });
      setIsAddOpen(false);
      setTitle('');
      setAmount('');
      setDescription('');
      setReceiptFile(null);
      await loadData();
      showSuccess('Expense recorded successfully!');
    } catch (err: any) {
      showError(err?.message || 'Failed to create expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingExpense || submitting) return;
    setSubmitting(true);
    try {
      await recordExpensePayment({
        expense_id: payingExpense.id,
        amount: payAmount,
        payment_method: payMethod,
        payment_date: payDate,
        notes: payNotes,
      });
      setPayingExpense(null);
      await loadData();
      showSuccess('Expense payment recorded!');
    } catch (err: any) {
      showError(err?.message || 'Failed to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateRecurring = async () => {
    try {
      const res = await generateMonthlyRecurringExpenses(monthFilter || todayStr.slice(0, 7));
      await loadData();
      showSuccess(
        res.createdCount > 0
          ? `Generated ${res.createdCount} monthly recurring obligation(s) (${res.skippedCount} already existed).`
          : `All monthly recurring obligations for ${monthFilter || todayStr.slice(0, 7)} are already generated.`
      );
    } catch (err: any) {
      showError(err?.message || 'Failed to generate recurring expenses.');
    }
  };

  const handleCancelExpense = async (exp: Expense) => {
    if (!window.confirm(`Cancel expense "${exp.title}" (${exp.expense_code})?`)) return;
    try {
      await cancelExpense(exp.id);
      await loadData();
      showSuccess('Expense cancelled.');
    } catch (err: any) {
      showError(err?.message || 'Failed to cancel expense.');
    }
  };

  const monthExpenses = useMemo(() => {
    if (!monthFilter) return expenses;
    return expenses.filter((e) => e.expense_date.startsWith(monthFilter));
  }, [expenses, monthFilter]);

  const filteredExpenses = useMemo(() => {
    return monthExpenses.filter((e) => {
      if (classificationFilter !== 'all' && e.classification !== classificationFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (statusFilter === 'overdue') {
        return e.payment_status !== 'paid' && Boolean(e.due_date) && (e.due_date as string) < todayStr;
      }
      if (statusFilter !== 'all' && e.payment_status !== statusFilter) return false;
      return true;
    });
  }, [monthExpenses, classificationFilter, categoryFilter, statusFilter, todayStr]);

  // Expense KPIs
  const metrics = useMemo(() => {
    const totalBusiness = monthExpenses
      .filter((e) => e.classification === 'business' && !e.is_loan_principal)
      .reduce((s, e) => s + Number(e.amount), 0);
    const totalPersonal = monthExpenses
      .filter((e) => e.classification === 'personal')
      .reduce((s, e) => s + Number(e.amount), 0);
    const household = monthExpenses
      .filter((e) => e.category === 'household' || e.category === 'home')
      .reduce((s, e) => s + Number(e.amount), 0);
    const rentTotal = monthExpenses
      .filter((e) => e.category === 'rent')
      .reduce((s, e) => s + Number(e.amount), 0);
    const emiLoan = monthExpenses
      .filter((e) => e.category === 'emi' || e.category === 'loan_repayment' || e.is_loan_principal)
      .reduce((s, e) => s + Number(e.amount), 0);

    const overdue = expenses.filter(
      (e) => e.payment_status !== 'paid' && Boolean(e.due_date) && (e.due_date as string) < todayStr
    );
    const upcoming = expenses.filter(
      (e) => e.payment_status !== 'paid' && Boolean(e.due_date) && (e.due_date as string) >= todayStr
    );

    const overdueAmount = overdue.reduce((s, e) => s + Math.max(0, Number(e.amount) - Number(e.amount_paid)), 0);
    const upcomingAmount = upcoming.reduce((s, e) => s + Math.max(0, Number(e.amount) - Number(e.amount_paid)), 0);

    return {
      totalBusiness,
      totalPersonal,
      household,
      rentTotal,
      emiLoan,
      overdueCount: overdue.length,
      overdueAmount,
      upcomingCount: upcoming.length,
      upcomingAmount,
    };
  }, [monthExpenses, expenses, todayStr]);

  // Monthly Trend Chart (Last 6 months)
  const monthlyTrendData = useMemo(() => {
    const map = new Map<string, { month: string; Business: number; Personal: number }>();
    expenses.forEach((e) => {
      const m = e.expense_date.slice(0, 7);
      const cur = map.get(m) || { month: m, Business: 0, Personal: 0 };
      if (e.classification === 'business') {
        cur.Business += Number(e.amount);
      } else {
        cur.Personal += Number(e.amount);
      }
      map.set(m, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);
  }, [expenses]);

  // Category Breakdown
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    monthExpenses.forEach((e) => {
      map.set(e.category, (map.get(e.category) || 0) + Number(e.amount));
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [monthExpenses]);

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>(EXPENSE_CATEGORIES.filter((c) => c.value !== 'custom').map((c) => c.value));
    expenses.forEach((e) => set.add(e.category));
    return Array.from(set);
  }, [expenses]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full min-w-0">
      <PageHeader
        title="Personal & Business Expenses"
        subtitle="Track business operating expenses, rent, EMI, loan repayments, and personal/household withdrawals separately"
        icon={<Wallet className="w-5 h-5 text-[#E31B23]" />}
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={handleGenerateRecurring}
              icon={<RefreshCw className="w-4 h-4 text-[#E31B23]" />}
            >
              Generate Monthly Recurring
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsAddOpen(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              Add Expense
            </Button>
          </>
        }
      />

      {migrationPending && (
        <div className="p-4 bg-[#FFFBEB] dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/50 rounded-2xl text-xs font-bold text-[#92400E] dark:text-amber-300 flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#D97706]" />
          <div>
            The <span className="font-mono">expenses</span> table requires applying V2 database migration{' '}
            <span className="font-mono">20261202000002_v2_inventory_supplier_expenses_and_finance.sql</span> to Supabase before storing expenses.
          </div>
        </div>
      )}

      {/* Accounting Separation Banner */}
      <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1A1A1A] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-semibold text-[#525252] dark:text-[#A3A3A3] flex items-center gap-2.5">
        <Building2 className="w-4 h-4 text-[#E31B23] shrink-0" />
        <span>
          <strong>Accounting Separation:</strong> Personal &amp; household expenses appear in Consolidated Cash Flow reports but <strong>never</strong> reduce Business Operating Profit. Loan principal repayments are tracked separately from operating expenses.
        </span>
      </div>

      {/* KPI Breakdown Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
          <p className="text-[11px] font-extrabold uppercase text-[#737373] flex items-center justify-between">
            <span>Business Operating</span>
            <Building2 className="w-4 h-4 text-[#E31B23]" />
          </p>
          <p className="text-2xl font-black text-[#171717] dark:text-white mt-1.5">
            ₹{metrics.totalBusiness.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[#737373] mt-0.5">Rent: ₹{metrics.rentTotal.toLocaleString('en-IN')}</p>
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
          <p className="text-[11px] font-extrabold uppercase text-[#737373] flex items-center justify-between">
            <span>Personal &amp; Household</span>
            <Home className="w-4 h-4 text-[#2563EB]" />
          </p>
          <p className="text-2xl font-black text-[#2563EB] mt-1.5">
            ₹{metrics.totalPersonal.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[#737373] mt-0.5">Household/Home: ₹{metrics.household.toLocaleString('en-IN')}</p>
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
          <p className="text-[11px] font-extrabold uppercase text-[#737373] flex items-center justify-between">
            <span>EMI &amp; Loan Repayments</span>
            <CreditCard className="w-4 h-4 text-[#D97706]" />
          </p>
          <p className="text-2xl font-black text-[#171717] dark:text-white mt-1.5">
            ₹{metrics.emiLoan.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[#737373] mt-0.5">Upcoming Dues ({metrics.upcomingCount}): ₹{metrics.upcomingAmount.toLocaleString('en-IN')}</p>
        </div>

        <div className="saas-card bg-[#FFF1F2] dark:bg-red-950/20 border border-[#FECDD3] dark:border-red-900/40 p-4 rounded-2xl">
          <p className="text-[11px] font-extrabold uppercase text-[#DC2626] flex items-center justify-between">
            <span>Overdue Obligations</span>
            <Clock className="w-4 h-4 text-[#DC2626]" />
          </p>
          <p className="text-2xl font-black text-[#DC2626] mt-1.5">
            ₹{metrics.overdueAmount.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[#B91C1C] mt-0.5">{metrics.overdueCount} overdue bill(s) needing payment</p>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-3.5 rounded-2xl flex flex-wrap items-center gap-3 text-xs font-bold">
        <div className="flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-[#E31B23]" />
          <input
            type="month"
            aria-label="Filter by month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
          />
          {monthFilter && (
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className="px-2.5 py-2 text-[11px] text-[#737373] hover:text-[#171717] cursor-pointer"
            >
              All Months
            </button>
          )}
        </div>

        <select
          value={classificationFilter}
          onChange={(e) => setClassificationFilter(e.target.value as any)}
          className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
        >
          <option value="all">All Classifications</option>
          <option value="business">Business Only</option>
          <option value="personal">Personal Only</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
        >
          <option value="all">All Categories</option>
          {uniqueCategories.map((c) => (
            <option key={c} value={c}>
              {c.replace(/_/g, ' ').toUpperCase()}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 min-h-[40px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl"
        >
          <option value="all">All Payment Statuses</option>
          <option value="paid">Paid</option>
          <option value="partial">Partially Paid</option>
          <option value="pending">Pending</option>
          <option value="overdue">Overdue Only</option>
        </select>
      </div>

      {/* Charts: Monthly Trend + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl">
          <h3 className="text-xs font-black uppercase tracking-wider text-[#525252] dark:text-[#A3A3A3] mb-3">
            Monthly Expense Trends (Business vs Personal)
          </h3>
          {monthlyTrendData.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-[#737373] font-semibold">
              No expense records yet to plot trend.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="Business" fill="#E31B23" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Personal" fill="#2563EB" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] p-4 rounded-2xl space-y-3">
          <h3 className="text-xs font-black uppercase tracking-wider text-[#525252] dark:text-[#A3A3A3]">
            Category Breakdown
          </h3>
          {categoryBreakdown.length === 0 ? (
            <p className="text-xs text-[#737373] py-8 text-center font-semibold">No expenses in selected period.</p>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {categoryBreakdown.map(([cat, total]) => (
                <div key={cat} className="flex items-center justify-between text-xs py-1.5 border-b border-[#F1F1F1] dark:border-[#262626]">
                  <span className="font-bold uppercase text-[#525252] dark:text-[#D4D4D4]">{cat.replace(/_/g, ' ')}</span>
                  <span className="font-black text-[#171717] dark:text-white">₹{total.toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Expense Ledger Table */}
      <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs font-semibold text-[#737373]">Loading expenses...</div>
        ) : loadError ? (
          <div className="p-8 text-center text-xs font-bold text-[#DC2626]">{loadError}</div>
        ) : filteredExpenses.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-[#737373]">
            No expenses match the selected filters. Click &quot;Add Expense&quot; to record an expense.
          </div>
        ) : (
          <div className="overflow-x-auto w-full">
            <table className="w-full min-w-[860px] text-left border-collapse text-xs font-semibold">
              <thead>
                <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E5E5] dark:border-[#2A2A2A] font-extrabold text-[#525252] dark:text-[#D4D4D4]">
                  <th className="py-3 px-4">Code / Date</th>
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-3 text-right">Paid</th>
                  <th className="py-3 px-3">Due Date</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626]">
                {filteredExpenses.map((exp) => {
                  const isOverdue =
                    exp.payment_status !== 'paid' && Boolean(exp.due_date) && (exp.due_date as string) < todayStr;
                  const balance = Math.max(0, Number(exp.amount) - Number(exp.amount_paid));
                  return (
                    <tr key={exp.id} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]">
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-[#E31B23] block">{exp.expense_code}</span>
                        <span className="text-[11px] text-[#737373]">{exp.expense_date}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-black text-[#171717] dark:text-white block">{exp.title}</span>
                        {exp.recurrence_type !== 'one_time' && (
                          <span className="text-[10px] font-bold text-[#2563EB] uppercase">
                            Recurring ({exp.recurrence_type})
                          </span>
                        )}
                        {exp.is_loan_principal && (
                          <span className="ml-1.5 text-[10px] font-bold text-[#D97706] uppercase">Loan Principal</span>
                        )}
                      </td>
                      <td className="py-3 px-4 uppercase text-[11px]">{exp.category.replace(/_/g, ' ')}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            exp.classification === 'business'
                              ? 'bg-[#FFF1F2] text-[#E31B23]'
                              : 'bg-[#EFF6FF] text-[#2563EB]'
                          }`}
                        >
                          {exp.classification}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black">
                        ₹{Number(exp.amount).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#16A34A]">
                        ₹{Number(exp.amount_paid).toLocaleString('en-IN')}
                      </td>
                      <td className={`py-3 px-3 font-mono ${isOverdue ? 'text-[#DC2626] font-black' : 'text-[#737373]'}`}>
                        {exp.due_date || '—'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            exp.payment_status === 'paid'
                              ? 'bg-[#F0FDF4] text-[#16A34A]'
                              : isOverdue
                              ? 'bg-[#FFF1F2] text-[#DC2626]'
                              : 'bg-[#FFFBEB] text-[#D97706]'
                          }`}
                        >
                          {exp.payment_status === 'paid' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {isOverdue ? 'OVERDUE' : exp.payment_status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {balance > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingExpense(exp);
                                setPayAmount(balance);
                                setPayDate(todayStr);
                                setPayNotes('');
                              }}
                              className="px-2.5 py-1 bg-[#FFF1F2] text-[#E31B23] hover:bg-[#E31B23] hover:text-white rounded-lg border border-[#FECDD3] font-bold text-[11px] cursor-pointer"
                            >
                              Pay ₹{balance.toLocaleString('en-IN')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCancelExpense(exp)}
                            className="p-1.5 text-[#737373] hover:text-[#DC2626] rounded-lg cursor-pointer"
                            title="Cancel expense"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {isAddOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl modal-enter my-auto max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
                <h2 className="text-base font-black text-[#171717] dark:text-white">Record Expense</h2>
                <button onClick={() => setIsAddOpen(false)} className="p-1.5 text-[#737373]">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs font-semibold">
                <div>
                  <label className="block font-bold mb-1">Expense Title *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Warehouse Monthly Rent / Delivery Van Diesel"
                    className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Category *</label>
                    <select
                      value={category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    >
                      {EXPENSE_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Classification *</label>
                    <select
                      value={classification}
                      onChange={(e) => setClassification(e.target.value as ExpenseClassification)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    >
                      <option value="business">Business Operating</option>
                      <option value="personal">Personal / Household Withdrawal</option>
                    </select>
                  </div>
                </div>

                {category === 'custom' && (
                  <div>
                    <label className="block font-bold mb-1">Custom Category Name *</label>
                    <input
                      type="text"
                      required
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value)}
                      placeholder="Enter custom category"
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 font-bold text-[#525252] dark:text-[#D4D4D4] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isLoanPrincipal}
                    onChange={(e) => setIsLoanPrincipal(e.target.checked)}
                    className="w-4 h-4 accent-[#E31B23]"
                  />
                  <span>Loan Principal Repayment (excluded from Business Operating Expenses in P&amp;L)</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Amount (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={amount}
                      onChange={(e) => setAmount(parseFloat(e.target.value) || '')}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-black"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Expense Date *</label>
                    <input
                      type="date"
                      required
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Due Date</label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Payment Status</label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as any)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    >
                      <option value="paid">Paid</option>
                      <option value="partial">Partially Paid</option>
                      <option value="pending">Pending</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Payment Method</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Recurrence</label>
                    <select
                      value={recurrenceType}
                      onChange={(e) => setRecurrenceType(e.target.value as ExpenseRecurrenceType)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    >
                      <option value="one_time">One-Time</option>
                      <option value="monthly">Monthly Recurring</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                </div>

                {paymentStatus === 'partial' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold mb-1">Amount Paid Now (₹)</label>
                      <input
                        type="number"
                        min="0"
                        max={Number(amount) || undefined}
                        step="any"
                        value={amountPaid}
                        onChange={(e) => setAmountPaid(parseFloat(e.target.value) || '')}
                        className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Payment Date</label>
                      <input
                        type="date"
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                      />
                    </div>
                  </div>
                )}

                {paymentStatus === 'paid' && (
                  <div>
                    <label className="block font-bold mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-bold mb-1">Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional notes, vendor, invoice #..."
                    className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Receipt Attachment (Optional JPG/PNG/PDF)</label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    className="w-full p-2 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl text-[11px]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#F1F1F1] dark:border-[#262626]">
                  <button
                    type="button"
                    onClick={() => setIsAddOpen(false)}
                    className="px-4 py-2.5 border border-[#E5E7EB] rounded-xl font-bold min-h-[44px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 bg-[#E31B23] text-white rounded-xl font-black min-h-[44px] disabled:opacity-50"
                  >
                    {submitting ? 'Saving...' : 'Save Expense'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Pay Pending/Partial Expense Modal */}
      {payingExpense && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl modal-enter">
              <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
                <h2 className="text-base font-black">Pay Expense Obligation</h2>
                <button onClick={() => setPayingExpense(null)} className="p-1.5 text-[#737373]">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handlePaySubmit} className="space-y-3 text-xs font-semibold">
                <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A]">
                  <p className="font-black">{payingExpense.title}</p>
                  <p className="text-[#737373]">
                    Remaining Balance: ₹
                    {Math.max(0, Number(payingExpense.amount) - Number(payingExpense.amount_paid)).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      min="1"
                      max={Math.max(0, Number(payingExpense.amount) - Number(payingExpense.amount_paid))}
                      step="any"
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] rounded-xl font-black"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Payment Date</label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] rounded-xl font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] rounded-xl font-bold"
                  >
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Notes</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    className="w-full p-2.5 bg-white dark:bg-[#1F1F1F] border border-[#E5E7EB] rounded-xl"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setPayingExpense(null)} className="px-4 py-2.5 border rounded-xl font-bold">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting} className="px-5 py-2.5 bg-[#E31B23] text-white rounded-xl font-black">
                    {submitting ? 'Saving...' : 'Confirm Payment'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
