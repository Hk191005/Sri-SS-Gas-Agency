/**
 * SRI SS GAS AGENCY V2.0 — Personal & Business Expense Management DB Logic
 */

import { supabase, isSupabaseConfigured, SupabaseNotConfiguredError } from './supabase';
import type { Expense, ExpenseClassification, ExpenseRecurrenceType } from '../types/database.types';
import { getTodayKolkataDate } from './db';

function assertBackendAccess() {
  if (!isSupabaseConfigured()) {
    throw new SupabaseNotConfiguredError();
  }
}

export const EXPENSE_CATEGORIES = [
  { value: 'rent', label: 'Rent', defaultClassification: 'business' as ExpenseClassification },
  { value: 'emi', label: 'EMI', defaultClassification: 'business' as ExpenseClassification },
  { value: 'loan_repayment', label: 'Loan Repayment', defaultClassification: 'business' as ExpenseClassification },
  { value: 'pending_dues', label: 'Pending Dues', defaultClassification: 'business' as ExpenseClassification },
  { value: 'electricity', label: 'Electricity', defaultClassification: 'business' as ExpenseClassification },
  { value: 'fuel', label: 'Fuel', defaultClassification: 'business' as ExpenseClassification },
  { value: 'transportation', label: 'Transportation', defaultClassification: 'business' as ExpenseClassification },
  { value: 'salaries', label: 'Salaries', defaultClassification: 'business' as ExpenseClassification },
  { value: 'maintenance', label: 'Maintenance', defaultClassification: 'business' as ExpenseClassification },
  { value: 'business_operating', label: 'Business Operating Expenses', defaultClassification: 'business' as ExpenseClassification },
  { value: 'personal', label: 'Personal Expenses', defaultClassification: 'personal' as ExpenseClassification },
  { value: 'household', label: 'Household Expenses', defaultClassification: 'personal' as ExpenseClassification },
  { value: 'home', label: 'Home Expenses', defaultClassification: 'personal' as ExpenseClassification },
  { value: 'custom', label: 'Custom Category', defaultClassification: 'business' as ExpenseClassification },
] as const;

export async function getExpenses(params?: {
  startDate?: string;
  endDate?: string;
  classification?: 'all' | 'business' | 'personal';
  category?: string;
  status?: 'all' | 'paid' | 'partial' | 'pending';
}): Promise<{ expenses: Expense[]; migrationPending: boolean }> {
  assertBackendAccess();

  let q = supabase
    .from('expenses')
    .select('*, payments:expense_payments(*)')
    .eq('is_cancelled', false)
    .order('expense_date', { ascending: false });

  if (params?.startDate) q = q.gte('expense_date', params.startDate);
  if (params?.endDate) q = q.lte('expense_date', params.endDate);
  if (params?.classification && params.classification !== 'all') {
    q = q.eq('classification', params.classification);
  }
  if (params?.category && params.category !== 'all') {
    q = q.eq('category', params.category);
  }
  if (params?.status && params.status !== 'all') {
    q = q.eq('payment_status', params.status);
  }

  const { data, error } = await q;
  if (error) {
    if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('Could not find the table')) {
      return { expenses: [], migrationPending: true };
    }
    throw new Error('Failed to load expenses: ' + error.message);
  }

  return { expenses: (data || []) as Expense[], migrationPending: false };
}

export async function createExpense(payload: {
  title: string;
  category: string;
  classification: ExpenseClassification;
  amount: number;
  expense_date: string;
  due_date?: string;
  payment_date?: string;
  payment_method: 'cash' | 'upi' | 'bank_transfer' | 'card' | 'other';
  payment_status: 'paid' | 'partial' | 'pending';
  amount_paid?: number;
  recurrence_type: ExpenseRecurrenceType;
  is_loan_principal?: boolean;
  description?: string;
  receipt_storage_path?: string;
}): Promise<{ id: string; expense_code: string }> {
  assertBackendAccess();

  if (!payload.title.trim()) throw new Error('Expense title is required.');
  if (!payload.amount || payload.amount <= 0) throw new Error('Expense amount must be greater than zero.');

  const { data, error } = await supabase.rpc('create_expense_v2', {
    p_title: payload.title.trim(),
    p_category: payload.category.trim().toLowerCase(),
    p_classification: payload.classification,
    p_amount: Number(payload.amount),
    p_expense_date: payload.expense_date,
    p_due_date: payload.due_date || null,
    p_payment_date: payload.payment_date || null,
    p_payment_method: payload.payment_method,
    p_payment_status: payload.payment_status,
    p_amount_paid: payload.amount_paid ?? null,
    p_recurrence_type: payload.recurrence_type,
    p_is_loan_principal: Boolean(payload.is_loan_principal),
    p_description: payload.description?.trim() || null,
    p_receipt_storage_path: payload.receipt_storage_path || null,
  });

  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('Expenses module requires applying V2 database migration (20261202000002).');
    }
    throw new Error(error.message);
  }

  return { id: (data as any).id, expense_code: (data as any).expense_code };
}

export async function recordExpensePayment(payload: {
  expense_id: string;
  amount: number;
  payment_method: 'cash' | 'upi' | 'bank_transfer' | 'card' | 'other';
  payment_date: string;
  notes?: string;
}): Promise<void> {
  assertBackendAccess();
  if (!payload.amount || payload.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const { data: exp, error: fetchErr } = await supabase
    .from('expenses')
    .select('id, amount, amount_paid, is_cancelled')
    .eq('id', payload.expense_id)
    .single();

  if (fetchErr || !exp) throw new Error('Expense record not found.');
  if (exp.is_cancelled) throw new Error('Cannot pay a cancelled expense.');

  const remaining = Math.max(0, Number(exp.amount) - Number(exp.amount_paid || 0));
  if (payload.amount > remaining + 0.01) {
    throw new Error(`Payment amount (₹${payload.amount}) exceeds remaining due (₹${remaining}).`);
  }

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id || null;

  const { error: payErr } = await supabase.from('expense_payments').insert({
    expense_id: payload.expense_id,
    amount: Math.round(payload.amount * 100) / 100,
    payment_method: payload.payment_method,
    payment_date: payload.payment_date,
    notes: payload.notes?.trim() || null,
    created_by: userId,
  });
  if (payErr) throw new Error(payErr.message);

  const newPaid = Math.min(Number(exp.amount), Number(exp.amount_paid || 0) + payload.amount);
  const newStatus = newPaid >= Number(exp.amount) ? 'paid' : 'partial';

  await supabase
    .from('expenses')
    .update({
      amount_paid: Math.round(newPaid * 100) / 100,
      payment_status: newStatus,
      payment_date: payload.payment_date,
      updated_at: new Date().toISOString(),
    })
    .eq('id', payload.expense_id);
}

export async function cancelExpense(expenseId: string): Promise<void> {
  assertBackendAccess();
  const { error } = await supabase
    .from('expenses')
    .update({ is_cancelled: true, updated_at: new Date().toISOString() })
    .eq('id', expenseId);
  if (error) throw new Error('Failed to cancel expense: ' + error.message);
}

/**
 * Generates monthly recurring obligations for the target YYYY-MM period without creating duplicates.
 */
export async function generateMonthlyRecurringExpenses(targetMonth?: string): Promise<{ createdCount: number; skippedCount: number }> {
  assertBackendAccess();
  const today = getTodayKolkataDate();
  const monthKey = targetMonth || today.slice(0, 7);

  const { data: allRecurring, error } = await supabase
    .from('expenses')
    .select('*')
    .eq('recurrence_type', 'monthly')
    .eq('is_cancelled', false)
    .order('expense_date', { ascending: true });

  if (error) {
    if (error.code === '42P01') return { createdCount: 0, skippedCount: 0 };
    throw new Error(error.message);
  }

  const rows = (allRecurring || []) as Expense[];
  // Group by root series ID
  const roots = new Map<string, Expense>();
  const existingPeriods = new Set<string>();

  for (const r of rows) {
    const rootId = r.recurrence_parent_id || r.id;
    if (!roots.has(rootId)) {
      roots.set(rootId, r);
    }
    const period = r.recurrence_period || r.expense_date.slice(0, 7);
    existingPeriods.add(`${rootId}::${period}`);
  }

  let createdCount = 0;
  let skippedCount = 0;
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id || null;

  for (const [rootId, template] of roots.entries()) {
    const key = `${rootId}::${monthKey}`;
    if (existingPeriods.has(key)) {
      skippedCount++;
      continue;
    }

    const templateDay = template.due_date ? template.due_date.slice(8, 10) : template.expense_date.slice(8, 10);
    const [yr, mo] = monthKey.split('-').map((n) => parseInt(n, 10));
    const maxDay = new Date(yr, mo, 0).getDate();
    const clampedDay = String(Math.min(maxDay, Math.max(1, parseInt(templateDay, 10) || 1))).padStart(2, '0');
    const targetDate = `${monthKey}-${clampedDay}`;

    const { error: insErr } = await supabase.from('expenses').insert({
      title: template.title,
      category: template.category,
      classification: template.classification,
      is_loan_principal: template.is_loan_principal,
      amount: template.amount,
      amount_paid: 0,
      expense_date: targetDate,
      due_date: targetDate,
      payment_method: template.payment_method,
      payment_status: 'pending',
      recurrence_type: 'monthly',
      recurrence_parent_id: rootId,
      recurrence_period: monthKey,
      description: template.description || `Auto-generated recurring obligation (${monthKey})`,
      created_by: userId,
    });

    if (!insErr) {
      createdCount++;
    } else {
      skippedCount++;
    }
  }

  return { createdCount, skippedCount };
}

export async function uploadExpenseReceipt(file: File): Promise<string> {
  assertBackendAccess();
  const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!allowedExts.includes(ext)) {
    throw new Error('Only JPG, PNG, or PDF receipts are allowed.');
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Receipt file size must be between 1 byte and 10 MB.');
  }
  const cleanPath = `receipts/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('expense-receipts').upload(cleanPath, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) throw new Error('Receipt upload failed: ' + error.message);
  return cleanPath;
}
