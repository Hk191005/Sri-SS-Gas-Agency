/**
 * SRI SS GAS AGENCY — Supplier Purchases, Deposits & Stock Inventory DB Logic
 * Handles dynamic supplier management, purchases, refundable cylinder deposits, settlements, and payments.
 */

import { supabase, isSupabaseConfigured, SupabaseNotConfiguredError } from './supabase';
import type {
  SupplierPurchase,
  SupplierPayment,
  SupplierCompany,
  SupplierCylinderDeposit,
} from '../types/database.types';

function assertBackendAccess() {
  if (!isSupabaseConfigured()) {
    throw new SupabaseNotConfiguredError();
  }
}

/**
 * Fetch all supplier purchases
 */
export async function getSupplierPurchases(): Promise<SupplierPurchase[]> {
  assertBackendAccess();

  const { data, error } = await supabase
    .from('supplier_purchases')
    .select('*, items:supplier_purchase_items(*, cylinder_type:cylinder_types(*)), payments:supplier_payments(*)')
    .order('invoice_date', { ascending: false });

  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Check if invoice number already exists for a supplier
 */
export async function checkDuplicateInvoice(supplierName: string, invoiceNumber: string): Promise<boolean> {
  assertBackendAccess();

  const cleanInv = invoiceNumber.trim().toUpperCase();
  const cleanSupp = supplierName.trim().toUpperCase();
  if (!cleanInv || !cleanSupp) return false;

  const { data } = await supabase
    .from('supplier_purchases')
    .select('id')
    .ilike('supplier_name', cleanSupp)
    .ilike('invoice_number', cleanInv)
    .neq('status', 'cancelled')
    .limit(1);

  return !!(data && data.length > 0);
}

/**
 * Create a new Supplier Purchase with line items, empty returns, and refundable cylinder deposits (Atomic V2 RPC with fallback)
 */
export async function createSupplierPurchase(payload: {
  supplier_name: string;
  supplier_company_id?: string;
  purchase_source?: 'manual' | 'ocr_upload';
  invoice_number: string;
  invoice_date: string;
  subtotal: number;
  tax_amount: number;
  additional_charges?: number;
  discount_amount?: number;
  deposit_total?: number;
  total_amount: number;
  amount_paid?: number;
  payment_method?: 'bank_transfer' | 'upi' | 'cash' | 'other';
  notes?: string;
  bill_storage_path?: string;
  status?: 'draft' | 'confirmed';
  idempotency_key?: string;
  items: Array<{
    cylinder_type_id: string;
    quantity: number;
    unit_price: number;
    tax_amount?: number;
    total_price: number;
    empty_returned_qty?: number;
    empty_unreturned_qty?: number;
    deposit_per_cylinder?: number;
  }>;
  extraction_info?: Record<string, any>;
}): Promise<SupplierPurchase> {
  assertBackendAccess();

  const idempotencyKey =
    payload.idempotency_key ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `SPUR-${crypto.randomUUID()}`
      : `SPUR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  // Primary: Atomic V2 DB RPC (validates totals, empty stock, deposits, and updates inventory_ledger atomically)
  try {
    const { data: v2Res, error: v2Err } = await supabase.rpc('create_supplier_purchase_v2', {
      p_supplier_name: payload.supplier_name.trim(),
      p_supplier_company_id: payload.supplier_company_id || null,
      p_purchase_source: payload.purchase_source || (payload.bill_storage_path ? 'ocr_upload' : 'manual'),
      p_invoice_number: payload.invoice_number.trim(),
      p_invoice_date: payload.invoice_date,
      p_items: payload.items.map((it) => ({
        cylinder_type_id: it.cylinder_type_id,
        quantity: it.quantity,
        unit_price: it.unit_price,
        tax_amount: it.tax_amount || 0,
        empty_returned_qty: it.empty_returned_qty || 0,
        empty_unreturned_qty:
          it.empty_unreturned_qty !== undefined
            ? it.empty_unreturned_qty
            : Math.max(0, it.quantity - (it.empty_returned_qty || 0)),
        deposit_per_cylinder: it.deposit_per_cylinder || 0,
      })),
      p_tax_amount: Number(payload.tax_amount) || 0,
      p_additional_charges: Number(payload.additional_charges) || 0,
      p_discount_amount: Number(payload.discount_amount) || 0,
      p_amount_paid: Number(payload.amount_paid) || 0,
      p_payment_method: payload.payment_method || 'bank_transfer',
      p_notes: payload.notes || null,
      p_bill_storage_path: payload.bill_storage_path || null,
      p_extraction_info: payload.extraction_info || null,
      p_idempotency_key: idempotencyKey,
    });

    if (!v2Err && v2Res && (v2Res as any).id) {
      const { data: createdRow } = await supabase
        .from('supplier_purchases')
        .select('*, items:supplier_purchase_items(*), payments:supplier_payments(*)')
        .eq('id', (v2Res as any).id)
        .single();
      if (createdRow) return createdRow as SupplierPurchase;
    }

    if (v2Err && v2Err.code !== '42883' && v2Err.code !== 'PGRST202') {
      throw new Error(v2Err.message);
    }
  } catch (err: any) {
    if (err?.message && !err.message.includes('Could not find the function')) {
      throw err;
    }
  }

  // Fallback for pre-V2 DB schema
  const status = payload.status || 'confirmed';
  const amountPaid = Math.max(0, Number(payload.amount_paid) || 0);
  const calcSubtotal = payload.items.reduce((s, it) => s + it.quantity * it.unit_price, 0);
  const calcDeposit = payload.items.reduce(
    (s, it) => s + (it.empty_unreturned_qty ?? 0) * (it.deposit_per_cylinder ?? 0),
    0
  );
  const calcTotal = Math.max(
    0,
    calcSubtotal +
      (Number(payload.tax_amount) || 0) +
      (Number(payload.additional_charges) || 0) -
      (Number(payload.discount_amount) || 0) +
      calcDeposit
  );
  const outstanding = Math.max(0, calcTotal - amountPaid);
  const source = payload.purchase_source || (payload.bill_storage_path ? 'ocr_upload' : 'manual');

  const { data: codeData } = await supabase.rpc('generate_supplier_purchase_code');
  const purchaseCode = codeData || `SPUR-${Date.now().toString().slice(-6)}`;
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id || null;

  const { data: purchase, error: pErr } = await supabase
    .from('supplier_purchases')
    .insert([
      {
        purchase_code: purchaseCode,
        supplier_name: payload.supplier_name.trim(),
        supplier_company_id: payload.supplier_company_id || null,
        purchase_source: source,
        invoice_number: payload.invoice_number.trim(),
        invoice_date: payload.invoice_date,
        subtotal: calcSubtotal,
        tax_amount: Number(payload.tax_amount) || 0,
        total_amount: calcTotal,
        amount_paid: amountPaid,
        outstanding_amount: outstanding,
        status,
        bill_storage_path: payload.bill_storage_path,
        notes: payload.notes,
        created_by: userId,
      },
    ])
    .select()
    .single();

  if (pErr) throw new Error('Supabase supplier purchase insertion failed: ' + pErr.message);

  if (payload.items && payload.items.length > 0) {
    const itemsToInsert = payload.items.map((it) => ({
      supplier_purchase_id: purchase.id,
      cylinder_type_id: it.cylinder_type_id,
      quantity: it.quantity,
      unit_price: it.unit_price,
      tax_amount: it.tax_amount || 0,
      total_price: it.quantity * it.unit_price,
    }));
    const { error: itemErr } = await supabase.from('supplier_purchase_items').insert(itemsToInsert);
    if (itemErr) throw new Error(itemErr.message);
  }

  if (amountPaid > 0) {
    await supabase.from('supplier_payments').insert([
      {
        supplier_purchase_id: purchase.id,
        amount: amountPaid,
        payment_method: payload.payment_method || 'bank_transfer',
        payment_date: payload.invoice_date,
        notes: 'Initial payment recorded at invoice confirmation',
        created_by: userId,
      },
    ]);
  }

  if (payload.extraction_info) {
    await supabase.from('bill_extractions').insert([
      {
        supplier_purchase_id: purchase.id,
        extraction_status: 'completed',
        raw_extracted_data: payload.extraction_info,
        reviewed_data: payload,
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
      },
    ]);
  }

  await supabase.from('audit_logs').insert([
    {
      user_id: userId,
      action: 'supplier_purchase_confirmed',
      entity_type: 'supplier_purchases',
      entity_id: purchase.id,
      metadata: { invoice_number: payload.invoice_number, total_amount: calcTotal, source },
    },
  ]);

  return purchase;
}

/**
 * Update an existing Supplier Purchase with line items (Atomic RPC)
 */
export async function updateSupplierPurchase(payload: {
  id: string;
  supplier_name: string;
  supplier_company_id?: string | null;
  invoice_number?: string;
  invoice_date: string;
  tax_amount?: number;
  notes?: string;
  items: Array<{
    cylinder_type_id: string;
    quantity: number;
    unit_price: number;
    tax_amount?: number;
    total_price: number;
  }>;
}): Promise<{ success: boolean; purchase_id: string; total_amount: number; outstanding_amount: number }> {
  assertBackendAccess();

  const { data, error } = await supabase.rpc('update_supplier_purchase', {
    p_purchase_id: payload.id,
    p_supplier_name: payload.supplier_name.trim(),
    p_supplier_company_id: payload.supplier_company_id || null,
    p_invoice_number: payload.invoice_number?.trim() || null,
    p_invoice_date: payload.invoice_date,
    p_tax_amount: payload.tax_amount || 0,
    p_notes: payload.notes || null,
    p_items: payload.items.map((it) => ({
      cylinder_type_id: it.cylinder_type_id,
      quantity: it.quantity,
      unit_price: it.unit_price,
      tax_amount: it.tax_amount || 0,
    })),
  });

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

/**
 * Permanently delete a Supplier Purchase (Atomic RPC, blocks if payments exist)
 */
export async function deleteSupplierPurchase(purchaseId: string): Promise<{ success: boolean; deleted_purchase_id: string }> {
  assertBackendAccess();

  const { data, error } = await supabase.rpc('delete_supplier_purchase', {
    p_purchase_id: purchaseId,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

/**
 * Cancel/void a Supplier Purchase (reverses inventory ledger & voids open deposits)
 */
export async function cancelSupplierPurchase(purchaseId: string, reason?: string): Promise<{ success: boolean; purchase_id: string; status: string }> {
  assertBackendAccess();

  const { data, error } = await supabase.rpc('cancel_supplier_purchase', {
    p_purchase_id: purchaseId,
    p_reason: reason || null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

/**
 * Record a payment against a Supplier Purchase (Atomic V2 RPC with fallback)
 */
export async function addSupplierPayment(payload: {
  supplier_purchase_id: string;
  amount: number;
  payment_method: string;
  payment_date: string;
  notes?: string;
}): Promise<SupplierPayment> {
  assertBackendAccess();

  if (!payload.amount || payload.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  // Try V2 atomic RPC first
  const { data: v2Data, error: v2Error } = await supabase.rpc('add_supplier_payment_v2', {
    p_supplier_purchase_id: payload.supplier_purchase_id,
    p_amount: payload.amount,
    p_payment_method: payload.payment_method,
    p_payment_date: payload.payment_date,
    p_notes: payload.notes || null,
  });

  if (!v2Error && v2Data) {
    return {
      id: (v2Data as any).payment_id,
      supplier_purchase_id: payload.supplier_purchase_id,
      amount: payload.amount,
      payment_method: payload.payment_method as any,
      payment_date: payload.payment_date,
      notes: payload.notes || null,
      created_at: new Date().toISOString(),
    };
  }

  if (v2Error && v2Error.code !== '42883' && v2Error.code !== 'PGRST202') {
    throw new Error(v2Error.message);
  }

  // Fallback for pre-V2 DB
  const { data: pur } = await supabase
    .from('supplier_purchases')
    .select('amount_paid, total_amount, outstanding_amount, status')
    .eq('id', payload.supplier_purchase_id)
    .single();

  if (!pur) throw new Error('Supplier purchase not found.');
  if (pur.status === 'cancelled') throw new Error('Cannot pay a cancelled supplier purchase.');
  if (payload.amount > Number(pur.outstanding_amount || 0)) {
    throw new Error(`Payment amount exceeds outstanding supplier balance (₹${pur.outstanding_amount}).`);
  }

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id || null;

  const { data: payment, error } = await supabase
    .from('supplier_payments')
    .insert([
      {
        supplier_purchase_id: payload.supplier_purchase_id,
        amount: payload.amount,
        payment_method: payload.payment_method,
        payment_date: payload.payment_date,
        notes: payload.notes,
        created_by: userId,
      },
    ])
    .select()
    .single();

  if (error) throw new Error(error.message);

  const newPaid = Number(pur.amount_paid || 0) + payload.amount;
  const newOutstanding = Math.max(0, Number(pur.total_amount || 0) - newPaid);
  await supabase
    .from('supplier_purchases')
    .update({ amount_paid: newPaid, outstanding_amount: newOutstanding, updated_at: new Date().toISOString() })
    .eq('id', payload.supplier_purchase_id);

  return payment;
}

/**
 * Fetch supplier cylinder deposit obligations & settlement history
 */
export async function getSupplierCylinderDeposits(): Promise<{
  deposits: SupplierCylinderDeposit[];
  migrationPending: boolean;
}> {
  assertBackendAccess();

  const { data, error } = await supabase
    .from('supplier_cylinder_deposits')
    .select('*, cylinder_type:cylinder_types(*), settlements:supplier_deposit_settlements(*)')
    .order('deposit_date', { ascending: false });

  if (error) {
    if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('Could not find the table')) {
      return { deposits: [], migrationPending: true };
    }
    throw new Error('Failed to load supplier cylinder deposits: ' + error.message);
  }

  return { deposits: (data || []) as SupplierCylinderDeposit[], migrationPending: false };
}

/**
 * Record later empty cylinder returns and deposit refund/adjustment against a supplier deposit obligation
 */
export async function recordSupplierEmptyReturn(payload: {
  supplier_deposit_id: string;
  return_qty: number;
  settlement_type: 'cash_refund' | 'bank_refund' | 'adjusted_against_purchase' | 'empty_returned_only';
  settlement_amount: number;
  settlement_date: string;
  notes?: string;
}): Promise<void> {
  assertBackendAccess();

  const { error } = await supabase.rpc('record_supplier_empty_return_v2', {
    p_supplier_deposit_id: payload.supplier_deposit_id,
    p_return_qty: payload.return_qty,
    p_settlement_type: payload.settlement_type,
    p_settlement_amount: payload.settlement_amount,
    p_settlement_date: payload.settlement_date,
    p_notes: payload.notes || null,
  });

  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('Supplier deposit settlements require applying V2 database migration (20261202000002).');
    }
    throw new Error(error.message);
  }
}

/**
 * Fetch all registered supplier companies
 */
export async function getSupplierCompanies(includeInactive: boolean = false): Promise<SupplierCompany[]> {
  assertBackendAccess();

  let q = supabase.from('supplier_companies').select('*').order('company_name');
  if (!includeInactive) {
    q = q.eq('is_active', true);
  }
  const { data, error } = await q;

  if (error) throw new Error('Failed to load supplier companies from Supabase: ' + error.message);
  return (data || []) as SupplierCompany[];
}

/**
 * Register a new supplier company
 */
export async function createSupplierCompany(payload: {
  company_name: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstin?: string;
  supplier_code?: string;
}): Promise<SupplierCompany> {
  assertBackendAccess();
  const cleanName = payload.company_name.trim();
  if (!cleanName) throw new Error('Supplier Company Name is required.');

  const { data, error } = await supabase
    .from('supplier_companies')
    .insert([
      {
        company_name: cleanName,
        contact_person: payload.contact_person?.trim() || null,
        phone: payload.phone?.trim() || null,
        email: payload.email?.trim() || null,
        address: payload.address?.trim() || null,
        gstin: payload.gstin?.trim() || null,
        supplier_code: payload.supplier_code?.trim() || null,
        is_active: true,
      },
    ])
    .select()
    .single();

  if (error) throw new Error('Failed to create supplier company in Supabase: ' + error.message);
  return data as SupplierCompany;
}

export async function updateSupplierCompany(
  id: string,
  updates: Partial<Omit<SupplierCompany, 'id' | 'created_at' | 'updated_at'>>
): Promise<SupplierCompany> {
  assertBackendAccess();
  const { data, error } = await supabase
    .from('supplier_companies')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw new Error('Failed to update supplier company: ' + error.message);
  return data as SupplierCompany;
}

/**
 * Upload supplier bill to private storage with extension & size validation
 */
export async function uploadSupplierBillFile(file: File): Promise<string> {
  assertBackendAccess();
  const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!allowedExts.includes(ext)) {
    throw new Error('Only JPG, PNG, or PDF supplier invoices are allowed.');
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Invoice attachment must be between 1 byte and 10 MB.');
  }
  const cleanPath = `supplier_bills/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;

  const { error } = await supabase.storage.from('supplier-bills').upload(cleanPath, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) {
    throw new Error('Failed to upload supplier bill file to storage: ' + error.message);
  }
  return cleanPath;
}
