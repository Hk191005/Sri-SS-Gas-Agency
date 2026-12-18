import { supabase, isSupabaseConfigured, SupabaseNotConfiguredError } from './supabase';
import { getSupplierPurchases } from './supplierDb';
import { notifyDataUpdated } from '../hooks/useDataSync';
import type {
  Customer,
  CustomerType,
  DocumentType,
  CustomerDocument,
  Cylinder,
  CylinderType,
  CylinderStatus,
  Purchase,
  Deposit,
  Payment,
  Delivery,
  DeliveryStatus,
  AuditLog,
  AgencySettings,
  DashboardStats,
  CylinderStockSummary,
  InventoryOpeningBalance,
  MonthlyInventoryItem,
  InventoryLedgerEntry,
  CustomerNote,
  ActivityTimelineItem,
  CylinderFinancialDefaults,
  CustomerMergeStats,
  CustomerMergeResult,
} from '../types/database.types';

// Default initial Agency Settings
export const DEFAULT_AGENCY_SETTINGS: AgencySettings = {
  id: 'a0000000-0000-4000-8000-000000000001',
  agency_name: 'SRI SS GAS AGENCY',
  subtitle: 'Gas Agency Management System',
  phone: '+91 9876543210',
  email: 'contact@srissgas.com',
  address: 'Tiruppur District, Tamil Nadu, India',
  // Selling Prices (Customer Refill)
  default_price_4kg: 650,
  default_price_12kg: 1700,
  default_price_17kg: 2552,
  default_price_21kg: 3152,
  default_price_33kg: 4850,
  // Buying Prices (Supplier Stock Acquisition)
  default_buying_price_4kg: 600,
  default_buying_price_12kg: 1625,
  default_buying_price_17kg: 2380,
  default_buying_price_21kg: 2940,
  default_buying_price_33kg: 4500,
  // Security Deposits (Held Cylinder Liability)
  default_deposit_4kg: 1000,
  default_deposit_12kg: 2000,
  default_deposit_17kg: 2500,
  default_deposit_21kg: 3000,
  default_deposit_33kg: 4000,
  // Refill Reminder Rules
  reminder_auto_enabled: true,
  reminder_interval_4kg: 14,
  reminder_interval_12kg: 30,
  reminder_interval_17kg: 60,
  reminder_interval_21kg: 60,
  reminder_interval_33kg: 60,
  reminder_lead_days_4kg: 2,
  reminder_lead_days_12kg: 3,
  reminder_lead_days_17kg: 5,
  reminder_lead_days_21kg: 5,
  reminder_lead_days_33kg: 5,
  // Opening Stock Inventory Defaults (Baseline Full Cylinders in stock)
  opening_stock_4kg: 0,
  opening_stock_12kg: 0,
  opening_stock_17kg: 0,
  opening_stock_21kg: 0,
  opening_stock_33kg: 0,
  // Legacy alias (read-only from existing database column)
  default_price_5kg: 650,
};

// Helper resolution functions for authoritative cylinder types
export function findCylinderTypeByWeight(types: CylinderType[], weightKg: number): CylinderType | undefined {
  return types.find((t) => Math.round(t.weight_kg) === Math.round(weightKg));
}

export function resolveCylinderTypeId(types: CylinderType[], input?: string | number | null): string {
  if (!types || types.length === 0) return '';
  if (!input) return types[0]?.id || '';
  if (typeof input === 'string' && isValidUUID(input)) {
    const found = types.find((t) => t.id === input);
    if (found) return found.id;
  }
  const str = String(input).toLowerCase();
  const weightNum = parseFloat(str.replace(/[^0-9.]/g, ''));
  if (!isNaN(weightNum)) {
    const found = types.find((t) => Math.round(t.weight_kg) === Math.round(weightNum));
    if (found) return found.id;
  }
  const byName = types.find((t) => t.name.toLowerCase().includes(str));
  if (byName) return byName.id;
  return types[0]?.id || '';
}

function assertBackendAccess(): void {
  if (!isSupabaseConfigured()) {
    throw new SupabaseNotConfiguredError();
  }
}

// Helper: Check for valid UUID format
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isValidUUID(id?: string | null): boolean {
  return typeof id === 'string' && UUID_REGEX.test(id);
}

// Authoritative central helper imported from customerLifecycle and re-exported
import { isCustomerActive, getCustomerStatusLabel } from './customerLifecycle';
export { isCustomerActive, getCustomerStatusLabel };


/**
 * Authoritative helper: returns the default selling (refill) price for a cylinder weight.
 */
export function getDefaultPriceForWeight(weightKg: number, settings: AgencySettings): number {
  switch (Math.round(weightKg)) {
    case 4:
    case 5: // Legacy fallback mapped to canonical 4 kg
      return settings.default_price_4kg ?? settings.default_price_5kg ?? 650;
    case 12:
      return settings.default_price_12kg ?? 1700;
    case 17:
      return settings.default_price_17kg ?? 2552;
    case 21:
      return settings.default_price_21kg ?? 3152;
    case 33:
      return settings.default_price_33kg ?? 4850;
    default:
      return 1700;
  }
}

/**
 * Authoritative helper: returns the default buying (acquisition) price for a cylinder weight.
 */
export function getDefaultBuyingPriceForWeight(weightKg: number, settings: AgencySettings): number {
  switch (Math.round(weightKg)) {
    case 4:
    case 5: // Legacy fallback mapped to canonical 4 kg
      return settings.default_buying_price_4kg ?? 600;
    case 12:
      return settings.default_buying_price_12kg ?? 1625;
    case 17:
      return settings.default_buying_price_17kg ?? 2380;
    case 21:
      return settings.default_buying_price_21kg ?? 2940;
    case 33:
      return settings.default_buying_price_33kg ?? 4500;
    default:
      return 1625;
  }
}

/**
 * Authoritative helper: returns the default security deposit for a cylinder weight.
 */
export function getDefaultDepositForWeight(weightKg: number, settings: AgencySettings): number {
  switch (Math.round(weightKg)) {
    case 4:
    case 5: // Legacy fallback mapped to canonical 4 kg
      return settings.default_deposit_4kg ?? 1000;
    case 12:
      return settings.default_deposit_12kg ?? 2000;
    case 17:
      return settings.default_deposit_17kg ?? 2500;
    case 21:
      return settings.default_deposit_21kg ?? 3000;
    case 33:
      return settings.default_deposit_33kg ?? 4000;
    default:
      return 2000;
  }
}

// -------------------------------------------------------------
// AGENCY SETTINGS & AUTHORITATIVE CYLINDER PRICING
// -------------------------------------------------------------

/**
 * Retrieves the single authoritative agency settings row from Supabase.
 */
export async function getAgencySettings(): Promise<AgencySettings> {
  assertBackendAccess();

  // Safe single-row resolution using limit(1)
  const { data, error } = await supabase.from('agency_settings').select('*').limit(1);
  if (!error && data && data.length > 0) {
    return data[0] as AgencySettings;
  }

  // If table exists but has no row, safely initialize with defaults
  if (!error && (!data || data.length === 0)) {
    const { data: inserted, error: insErr } = await supabase
      .from('agency_settings')
      .insert({
        agency_name: 'SRI SS GAS AGENCY',
        subtitle: 'Gas Agency Management System',
        phone: '+91 9876543210',
        email: 'contact@srissgas.com',
        address: 'Tiruppur District, Tamil Nadu, India',
        default_price_4kg: 650,
        default_price_12kg: 1700,
        default_price_17kg: 2552,
        default_price_21kg: 3152,
        default_buying_price_4kg: 600,
        default_buying_price_12kg: 1625,
        default_buying_price_17kg: 2380,
        default_buying_price_21kg: 2940,
        default_deposit_4kg: 1000,
        default_deposit_12kg: 2000,
        default_deposit_17kg: 2500,
        default_deposit_21kg: 3000,
      })
      .select()
      .single();
    if (!insErr && inserted) return inserted as AgencySettings;
    if (insErr) {
      console.error('Supabase initial agency_settings insert failed:', insErr.message);
    }
  }
  if (error) {
    console.error('Supabase getAgencySettings failed:', error.message);
  }

  return DEFAULT_AGENCY_SETTINGS;
}

/**
 * Persists updated agency settings, selling prices, buying prices, and deposits to Supabase.
 */
export async function updateAgencySettings(settings: Partial<AgencySettings>): Promise<AgencySettings> {
  assertBackendAccess();

  // Validate numeric fields (>= 0 and finite numbers)
  const validated: Partial<AgencySettings> = { ...settings };
  const numericFields: Array<keyof AgencySettings> = [
    'default_price_4kg',
    'default_price_12kg',
    'default_price_17kg',
    'default_price_21kg',
    'default_price_33kg',
    'default_buying_price_4kg',
    'default_buying_price_12kg',
    'default_buying_price_17kg',
    'default_buying_price_21kg',
    'default_buying_price_33kg',
    'default_deposit_4kg',
    'default_deposit_12kg',
    'default_deposit_17kg',
    'default_deposit_21kg',
    'default_deposit_33kg',
    'opening_stock_4kg',
    'opening_stock_12kg',
    'opening_stock_17kg',
    'opening_stock_21kg',
    'opening_stock_33kg',
    'default_price_5kg', // Real column in Postgres schema, kept for legacy compatibility
  ];

  for (const field of numericFields) {
    if (validated[field] !== undefined) {
      const val = Number(validated[field]);
      if (isNaN(val) || !isFinite(val) || val < 0) {
        throw new Error(`Pricing/Deposit value for ${field} must be a valid non-negative number.`);
      }
      (validated as any)[field] = val;
    }
  }

  // Ensure 4kg and legacy 5kg selling price fields are harmonized
  if (validated.default_price_4kg !== undefined) {
    validated.default_price_5kg = validated.default_price_4kg;
  } else if (validated.default_price_5kg !== undefined) {
    validated.default_price_4kg = validated.default_price_5kg;
  }

  // 1. Resolve real target primary key UUID without assuming frontend strings
  let targetId = isValidUUID(validated.id) ? validated.id : undefined;
  if (!targetId) {
    const { data: existingRows, error: exErr } = await supabase.from('agency_settings').select('id').limit(1);
    if (!exErr && existingRows && existingRows.length > 0 && isValidUUID(existingRows[0].id)) {
      targetId = existingRows[0].id;
    }
  }

  let updatedRecord: AgencySettings;

  const updatePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (validated.agency_name !== undefined) updatePayload.agency_name = validated.agency_name.trim();
  if (validated.subtitle !== undefined) updatePayload.subtitle = validated.subtitle.trim();
  if (validated.phone !== undefined) updatePayload.phone = validated.phone.trim();
  if (validated.email !== undefined) updatePayload.email = validated.email.trim();
  if (validated.address !== undefined) updatePayload.address = validated.address.trim();

  for (const field of numericFields) {
    if (validated[field] !== undefined) {
      updatePayload[field] = validated[field];
    }
  }

  const reminderFields: Array<keyof AgencySettings> = [
    'reminder_auto_enabled',
    'reminder_interval_4kg',
    'reminder_interval_12kg',
    'reminder_interval_17kg',
    'reminder_interval_21kg',
    'reminder_interval_33kg',
    'reminder_lead_days_4kg',
    'reminder_lead_days_12kg',
    'reminder_lead_days_17kg',
    'reminder_lead_days_21kg',
    'reminder_lead_days_33kg',
  ];
  for (const field of reminderFields) {
    if (validated[field] !== undefined) {
      updatePayload[field] = validated[field];
    }
  }

  if (targetId) {
    const { data, error } = await supabase
      .from('agency_settings')
      .update(updatePayload)
      .eq('id', targetId)
      .select()
      .single();
    if (error) throw new Error('Supabase update agency settings failed: ' + error.message);
    updatedRecord = data as AgencySettings;
  } else {
    const { data, error } = await supabase
      .from('agency_settings')
      .insert({
        agency_name: updatePayload.agency_name || 'SRI SS GAS AGENCY',
        subtitle: updatePayload.subtitle || 'Gas Agency Management System',
        phone: updatePayload.phone || '+91 9876543210',
        email: updatePayload.email || 'contact@srissgas.com',
        address: updatePayload.address || 'Tiruppur District, Tamil Nadu, India',
        default_price_4kg: updatePayload.default_price_4kg ?? updatePayload.default_price_5kg ?? 650,
        default_price_12kg: updatePayload.default_price_12kg ?? 1700,
        default_price_17kg: updatePayload.default_price_17kg ?? 2552,
        default_price_21kg: updatePayload.default_price_21kg ?? 3152,
        default_price_33kg: updatePayload.default_price_33kg ?? 4850,
        default_buying_price_4kg: updatePayload.default_buying_price_4kg ?? 600,
        default_buying_price_12kg: updatePayload.default_buying_price_12kg ?? 1625,
        default_buying_price_17kg: updatePayload.default_buying_price_17kg ?? 2380,
        default_buying_price_21kg: updatePayload.default_buying_price_21kg ?? 2940,
        default_buying_price_33kg: updatePayload.default_buying_price_33kg ?? 4500,
        default_deposit_4kg: updatePayload.default_deposit_4kg ?? 1000,
        default_deposit_12kg: updatePayload.default_deposit_12kg ?? 2000,
        default_deposit_17kg: updatePayload.default_deposit_17kg ?? 2500,
        default_deposit_21kg: updatePayload.default_deposit_21kg ?? 3000,
        default_deposit_33kg: updatePayload.default_deposit_33kg ?? 4000,
        ...updatePayload,
      })
      .select()
      .single();
    if (error) throw new Error('Supabase insert agency settings failed: ' + error.message);
    updatedRecord = data as AgencySettings;
  }

  // 2. Sync to cylinder_types table by weight_kg
  try {
    const weightSyncMap: Record<number, { price?: number; buyingPrice?: number; deposit?: number }> = {
      4: {
        price: updatedRecord.default_price_4kg ?? updatedRecord.default_price_5kg,
        buyingPrice: updatedRecord.default_buying_price_4kg,
        deposit: updatedRecord.default_deposit_4kg,
      },
      12: {
        price: updatedRecord.default_price_12kg,
        buyingPrice: updatedRecord.default_buying_price_12kg,
        deposit: updatedRecord.default_deposit_12kg,
      },
      17: {
        price: updatedRecord.default_price_17kg,
        buyingPrice: updatedRecord.default_buying_price_17kg,
        deposit: updatedRecord.default_deposit_17kg,
      },
      21: {
        price: updatedRecord.default_price_21kg,
        buyingPrice: updatedRecord.default_buying_price_21kg,
        deposit: updatedRecord.default_deposit_21kg,
      },
      33: {
        price: updatedRecord.default_price_33kg,
        buyingPrice: updatedRecord.default_buying_price_33kg,
        deposit: updatedRecord.default_deposit_33kg,
      },
    };

    for (const [weightStr, values] of Object.entries(weightSyncMap)) {
      const payload: Record<string, any> = {};
      if (values.price !== undefined) payload.default_price = values.price;
      if (values.buyingPrice !== undefined) payload.default_buying_price = values.buyingPrice;
      if (values.deposit !== undefined) payload.default_deposit = values.deposit;
      if (Object.keys(payload).length > 0) {
        await supabase
          .from('cylinder_types')
          .update(payload)
          .eq('weight_kg', Number(weightStr));
      }
    }
  } catch (e) {
    // Non-blocking sync
  }

  return updatedRecord;
}

/**
 * Raw cylinder metadata query from Supabase
 */
async function getCylinderTypesRaw(): Promise<CylinderType[]> {
  assertBackendAccess();

  const { data, error } = await supabase.from('cylinder_types').select('*').eq('is_active', true).order('weight_kg');
  if (error) throw new Error('Supabase cylinder_types query failed: ' + error.message);
  if (data && data.length > 0) return data as CylinderType[];

  return [];
}

/**
 * Master Financial Defaults Resolver:
 * Resolves sellingPrice, buyingPrice, and securityDeposit for each cylinder size from agency_settings.
 */
export async function getCurrentCylinderFinancialDefaults(): Promise<CylinderFinancialDefaults> {
  const settings = await getAgencySettings();
  const def4Selling = settings.default_price_4kg ?? settings.default_price_5kg ?? 650;
  const def4Buying = settings.default_buying_price_4kg ?? 600;
  const def4Deposit = settings.default_deposit_4kg ?? 1000;

  return {
    4: {
      sellingPrice: def4Selling,
      buyingPrice: def4Buying,
      securityDeposit: def4Deposit,
    },
    12: {
      sellingPrice: settings.default_price_12kg ?? 1700,
      buyingPrice: settings.default_buying_price_12kg ?? 1625,
      securityDeposit: settings.default_deposit_12kg ?? 2000,
    },
    17: {
      sellingPrice: settings.default_price_17kg ?? 2552,
      buyingPrice: settings.default_buying_price_17kg ?? 2380,
      securityDeposit: settings.default_deposit_17kg ?? 2500,
    },
    21: {
      sellingPrice: settings.default_price_21kg ?? 3152,
      buyingPrice: settings.default_buying_price_21kg ?? 2940,
      securityDeposit: settings.default_deposit_21kg ?? 3000,
    },
    33: {
      sellingPrice: settings.default_price_33kg ?? 4850,
      buyingPrice: settings.default_buying_price_33kg ?? 4500,
      securityDeposit: settings.default_deposit_33kg ?? 4000,
    },
  };
}

export const SUPPORTED_CYLINDER_WEIGHTS = [4, 12, 17, 21, 33] as const;

/**
 * Central Current Selling Prices Resolver:
 * Joins cylinder metadata with selling prices from agency_settings.
 * Restricts to ONLY authoritative supported sizes: 4KG, 12KG, 17KG, 21KG, 33KG.
 */
export async function getCurrentCylinderPrices(): Promise<{
  cylinderTypes: CylinderType[];
  pricesByWeight: Record<number, number>;
  settings: AgencySettings;
}> {
  const [settings, types] = await Promise.all([
    getAgencySettings(),
    getCylinderTypesRaw(),
  ]);

  const pricesByWeight: Record<number, number> = {
    4: settings.default_price_4kg ?? settings.default_price_5kg ?? 650,
    12: settings.default_price_12kg ?? 1700,
    17: settings.default_price_17kg ?? 2552,
    21: settings.default_price_21kg ?? 3152,
    33: settings.default_price_33kg ?? 4850,
  };

  // Authoritative restriction: ONLY 4KG, 12KG, 17KG, 21KG, 33KG
  const canonicalWeights = [4, 12, 17, 21, 33];
  const resolvedTypes: CylinderType[] = canonicalWeights.map((w) => {
    const matched = types.find((t) => Math.round(t.weight_kg) === w);
    if (matched) {
      return {
        ...matched,
        name: `${w}KG`,
        weight_kg: w,
        default_price: getDefaultPriceForWeight(w, settings),
        default_buying_price: getDefaultBuyingPriceForWeight(w, settings),
        default_deposit: getDefaultDepositForWeight(w, settings),
      };
    }
    return {
      id: `cyl-type-${w}kg`,
      name: `${w}KG`,
      weight_kg: w,
      default_price: getDefaultPriceForWeight(w, settings),
      default_buying_price: getDefaultBuyingPriceForWeight(w, settings),
      default_deposit: getDefaultDepositForWeight(w, settings),
      is_active: true,
    };
  });

  return {
    cylinderTypes: resolvedTypes,
    pricesByWeight,
    settings,
  };
}

/**
 * Central Current Buying Prices Resolver (For Supplier Purchases & Inventory Stock Inflow):
 */
export async function getCurrentCylinderBuyingPrices(): Promise<CylinderType[]> {
  const { cylinderTypes } = await getCurrentCylinderPrices();
  return cylinderTypes;
}

/**
 * Central Current Security Deposits Resolver:
 */
export async function getCurrentCylinderDeposits(): Promise<CylinderType[]> {
  const { cylinderTypes } = await getCurrentCylinderPrices();
  return cylinderTypes;
}

/**
 * Returns active cylinder types with authoritative default_price resolved dynamically from agency_settings.
 */
export async function getCylinderTypes(): Promise<CylinderType[]> {
  const { cylinderTypes } = await getCurrentCylinderPrices();
  return cylinderTypes;
}

// -------------------------------------------------------------
// CUSTOMER MANAGEMENT & SAFE DELETION
// -------------------------------------------------------------
export async function getCustomers(params?: {
  search?: string;
  type?: CustomerType | 'all';
  activeOnly?: boolean;
  page?: number;
  limit?: number;
}): Promise<{ customers: Customer[]; total: number }> {
  assertBackendAccess();
  const { search = '', type = 'all', activeOnly = false, page = 1, limit = 50 } = params || {};

  let query = supabase.from('customers').select('*', { count: 'exact' });

  if (activeOnly) {
    query = query.eq('is_active', true).is('deleted_at', null);
  }
  if (type !== 'all') {
    query = query.eq('customer_type', type);
  }
  if (search.trim()) {
    const term = `%${search.trim()}%`;
    query = query.or(
      `customer_code.ilike.${term},name.ilike.${term},company_name.ilike.${term},contact_person_name.ilike.${term},phone.ilike.${term},alternate_phone.ilike.${term},street.ilike.${term},area1.ilike.${term},city.ilike.${term},landmark.ilike.${term}`
    );
  }
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);

  if (!error && data) {
    return { customers: data as Customer[], total: count || data.length };
  }
  if (error) throw new Error('Supabase query customers failed: ' + error.message);

  return { customers: [], total: 0 };
}

/**
 * Retrieves side-by-side comparison metrics for a customer prior to merging.
 */
export async function getCustomerStatsForMerge(customerId: string): Promise<CustomerMergeStats> {
  assertBackendAccess();
  const customer = await getCustomerById(customerId);
  if (!customer) throw new Error('Customer record not found.');

  const [pRes, pyRes, dRes, delRes, docRes, cylRes, nRes, fRes, fin] = await Promise.all([
    supabase.from('purchases').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('payments').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('deposits').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('deliveries').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('customer_documents').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('cylinders').select('id', { count: 'exact', head: true }).eq('current_customer_id', customerId),
    supabase.from('customer_notes').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('customer_followups').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    getCustomerFinancials(customerId),
  ]);

  return {
    customer,
    purchasesCount: pRes.count || 0,
    paymentsCount: pyRes.count || 0,
    depositsCount: dRes.count || 0,
    deliveriesCount: delRes.count || 0,
    documentsCount: docRes.count || 0,
    cylindersCount: cylRes.count || 0,
    notesCount: nRes.count || 0,
    followupsCount: fRes.count || 0,
    totalGasPurchases: fin.totalGasPurchases,
    totalPayments: fin.totalPayments,
    outstanding: fin.outstanding,
  };
}

/**
 * Atomically merges a duplicate customer account into a primary customer account.
 * Transfers all transactions, payments, deposits, deliveries, documents, cylinders, notes, followups.
 * Safe and rollback-protected via PostgreSQL RPC function.
 */
export async function mergeCustomers(
  primaryId: string,
  duplicateId: string,
  userId?: string
): Promise<CustomerMergeResult> {
  assertBackendAccess();
  if (!primaryId || !isValidUUID(primaryId)) {
    throw new Error('Valid Primary Customer ID is required.');
  }
  if (!duplicateId || !isValidUUID(duplicateId)) {
    throw new Error('Valid Duplicate Customer ID is required.');
  }
  if (primaryId === duplicateId) {
    throw new Error('Primary Customer and Duplicate Customer cannot be the same account.');
  }

  const { data, error } = await supabase.rpc('merge_customers', {
    p_primary_id: primaryId,
    p_duplicate_id: duplicateId,
    p_user_id: userId || null,
  });

  if (error) {
    throw new Error('Customer merge operation failed: ' + error.message);
  }

  return data as CustomerMergeResult;
}

/**
 * Safe Customer Deletion Workflow:
 * - If customer has ZERO historical transactions: Executes permanent SQL deletion.
 * - If customer has historical financial records: Executes safe soft-deletion/archiving (deleted_at = now()).
 */
export async function deleteCustomer(customerId: string): Promise<{
  success: boolean;
  mode: 'permanently_deleted' | 'soft_deleted';
  message: string;
}> {
  assertBackendAccess();
  if (!customerId) throw new Error('Customer ID is required.');

  const customer = await getCustomerById(customerId);
  if (!customer) throw new Error('Customer record not found.');

  // 1. Check all dependent records referencing customer_id
  const [pRes, pyRes, dRes, delRes] = await Promise.all([
    supabase.from('purchases').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('payments').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('deposits').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
    supabase.from('deliveries').select('id', { count: 'exact', head: true }).eq('customer_id', customerId),
  ]);
  const purchaseCount = pRes.count || 0;
  const paymentCount = pyRes.count || 0;
  const depositCount = dRes.count || 0;
  const deliveryCount = delRes.count || 0;

  const totalHistoricalRecords = purchaseCount + paymentCount + depositCount + deliveryCount;

  // 2. Decision: Soft Delete vs Permanent Delete
  if (totalHistoricalRecords > 0) {
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('customers')
      .update({ is_active: false, deleted_at: now, updated_at: now })
      .eq('id', customerId);
    if (error) throw new Error('Failed to archive customer: ' + error.message);

    await logAudit('Customer Archived / Soft-Deleted', 'customers', customerId, {
      customer_code: customer.customer_code,
      name: customer.name,
      historical_records: totalHistoricalRecords,
    });

    return {
      success: true,
      mode: 'soft_deleted',
      message: `Customer account archived successfully. ${totalHistoricalRecords} historical records preserved.`,
    };
  } else {
    // Permanent SQL Delete: Cascade delete notes/documents/followups first
    await supabase.from('customer_notes').delete().eq('customer_id', customerId);
    await supabase.from('customer_documents').delete().eq('customer_id', customerId);
    await supabase.from('customer_followups').delete().eq('customer_id', customerId);

    const { error } = await supabase.from('customers').delete().eq('id', customerId);
    if (error) throw new Error('Failed to permanently delete customer: ' + error.message);

    await logAudit('Customer Permanently Deleted', 'customers', customerId, {
      customer_code: customer.customer_code,
      name: customer.name,
    });

    return {
      success: true,
      mode: 'permanently_deleted',
      message: 'Customer account permanently deleted.',
    };
  }
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  assertBackendAccess();

  const { data, error } = await supabase.from('customers').select('*').eq('id', id).single();
  if (!error && data) return data as Customer;
  if (error && error.code !== 'PGRST116') throw new Error('Supabase get customer failed: ' + error.message);

  return null;
}

export interface SearchCustomersForSaleResult {
  customers: Customer[];
  totalCount: number;
  hasMore: boolean;
}

/**
 * Server-side paginated customer search for Sales & Billing.
 * Prevents downloading the entire customer database into the browser.
 */
export async function searchCustomersForSale(params: {
  query?: string;
  includeInactive?: boolean;
  limit?: number;
  offset?: number;
}): Promise<SearchCustomersForSaleResult> {
  assertBackendAccess();
  const cleanQuery = (params.query || '').trim();
  const includeInactive = Boolean(params.includeInactive);
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const offset = Math.max(0, params.offset ?? 0);

  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc('search_customers_for_sale', {
      p_query: cleanQuery,
      p_include_inactive: includeInactive,
      p_limit: limit,
      p_offset: offset,
    });
    if (!rpcError && rpcData) {
      const list = ((rpcData.customers || []) as Customer[]).filter((c) => includeInactive || isCustomerActive(c));
      return {
        customers: list,
        totalCount: Number(rpcData.total_count ?? list.length),
        hasMore: Boolean(rpcData.has_more),
      };
    }
    if (rpcError && !rpcError.message?.includes('Could not find the function') && rpcError.code !== 'PGRST202' && rpcError.code !== '42883') {
      throw new Error(rpcError.message);
    }
  } catch (err: any) {
    if (err?.message?.includes('Access denied') || err?.message?.includes('Authentication required')) {
      throw err;
    }
  }

  // Fallback: server-side paginated PostgREST query
  let q = supabase
    .from('customers')
    .select(
      'id, customer_code, customer_type, name, company_name, contact_person_name, phone, alternate_phone, street, area1, area2, city, district, pincode, is_active, deleted_at, created_at, updated_at',
      { count: 'exact' }
    )
    .is('deleted_at', null);

  if (!includeInactive) {
    q = q.eq('is_active', true);
  }

  if (cleanQuery) {
    // Strip PostgREST filter syntax delimiters safely
    const safe = cleanQuery.replace(/[,()*%\\]/g, ' ').trim();
    if (safe) {
      const pattern = `%${safe}%`;
      q = q.or(
        [
          `name.ilike.${pattern}`,
          `customer_code.ilike.${pattern}`,
          `phone.ilike.${pattern}`,
          `alternate_phone.ilike.${pattern}`,
          `company_name.ilike.${pattern}`,
          `contact_person_name.ilike.${pattern}`,
          `street.ilike.${pattern}`,
          `area1.ilike.${pattern}`,
          `area2.ilike.${pattern}`,
          `city.ilike.${pattern}`,
          `pincode.ilike.${pattern}`,
        ].join(',')
      );
    }
  }

  const { data, error, count } = await q
    .order('name', { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    throw new Error('Customer search failed: ' + error.message);
  }

  const rows = ((data || []) as Customer[]).filter((c) => includeInactive || isCustomerActive(c));
  const totalCount = count ?? rows.length;
  return {
    customers: rows,
    totalCount,
    hasMore: offset + rows.length < totalCount,
  };
}

function sanitizeCustomerDbPayload(payload: Partial<Customer>): Record<string, any> {
  const allowedKeys = [
    'customer_type',
    'name',
    'company_name',
    'contact_person_name',
    'phone',
    'alternate_phone',
    'area1',
    'area2',
    'street',
    'landmark',
    'city',
    'pincode',
    'district',
    'latitude',
    'longitude',
    'notes',
    'is_active',
    'deleted_at',
  ];
  const sanitized: Record<string, any> = {};
  for (const key of allowedKeys) {
    if (key in payload && (payload as any)[key] !== undefined) {
      sanitized[key] = (payload as any)[key];
    }
  }
  return sanitized;
}

export async function createCustomer(payload: Omit<Customer, 'id' | 'customer_code' | 'created_at' | 'updated_at'>): Promise<Customer> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const dbPayload = sanitizeCustomerDbPayload(payload);
  const { data, error } = await supabase
    .from('customers')
    .insert({
      ...dbPayload,
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (!error && data) {
    await logAudit('Customer Created', 'customers', data.id, { name: data.name, code: data.customer_code });
    return data as Customer;
  }
  if (error) throw new Error('Failed to create customer in Supabase: ' + error.message);

  throw new Error('Customer creation failed.');
}

export async function createCustomerWithInitialGas(payload: {
  customer_type: 'individual' | 'company';
  name: string;
  company_name?: string;
  contact_person_name?: string;
  phone: string;
  alternate_phone?: string;
  area1?: string;
  area2?: string;
  street?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  district?: string;
  latitude?: number;
  longitude?: number;
  notes?: string;
  sms_enabled?: boolean;
  whatsapp_enabled?: boolean;
  email_enabled?: boolean;
  marketing_enabled?: boolean;
  // Initial Gas
  cylinder_type_id?: string;
  quantity?: number;
  unit_price?: number;
  deposit_amount?: number;
  payment_amount?: number;
  payment_method?: 'cash' | 'upi' | 'bank_transfer' | 'other';
  purchase_date?: string;
}): Promise<Customer> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const sanitizedCylinderTypeId = isValidUUID(payload.cylinder_type_id) ? payload.cylinder_type_id : null;

  const { data: rpcRes, error: rpcErr } = await supabase.rpc('create_customer_with_initial_gas', {
    p_customer_type: payload.customer_type,
    p_name: payload.name,
    p_company_name: payload.company_name || null,
    p_contact_person_name: payload.contact_person_name || null,
    p_phone: payload.phone,
    p_alternate_phone: payload.alternate_phone || null,
    p_area1: payload.area1 || null,
    p_area2: payload.area2 || null,
    p_street: payload.street || null,
    p_landmark: payload.landmark || null,
    p_city: payload.city || 'Tiruppur',
    p_pincode: payload.pincode || null,
    p_district: payload.district || 'Tiruppur',
    p_latitude: payload.latitude || null,
    p_longitude: payload.longitude || null,
    p_notes: payload.notes || null,
    p_cylinder_type_id: sanitizedCylinderTypeId,
    p_quantity: payload.quantity || 0,
    p_unit_price: payload.unit_price || 0,
    p_deposit_amount: payload.deposit_amount || 0,
    p_payment_amount: payload.payment_amount || 0,
    p_payment_method: payload.payment_method || 'cash',
    p_purchase_date: payload.purchase_date || now.split('T')[0],
  });

  if (rpcErr) {
    throw new Error('Supabase customer creation failed: ' + rpcErr.message);
  }

  if (rpcRes && rpcRes.customer_id) {
    const created = await getCustomerById(rpcRes.customer_id);
    if (created) return created;
  }

  throw new Error('Failed to retrieve newly created customer record from Supabase.');
}

export async function updateCustomer(id: string, payload: Partial<Customer>): Promise<Customer> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const dbPayload = sanitizeCustomerDbPayload(payload);
  const { data, error } = await supabase.from('customers').update({ ...dbPayload, updated_at: now }).eq('id', id).select().single();
  if (!error && data) {
    await logAudit('Customer Updated', 'customers', id, payload);
    return data as Customer;
  }
  if (error) throw new Error('Failed to update customer in Supabase: ' + error.message);

  throw new Error('Customer update failed.');
}

export async function toggleCustomerActive(id: string, isActive: boolean): Promise<Customer> {
  if (isActive) {
    // When reactivating, explicitly restore is_active: true and clear any soft-deletion timestamp
    return updateCustomer(id, { is_active: true, deleted_at: null });
  } else {
    // When deactivating, set is_active: false and deleted_at: current timestamp
    const now = new Date().toISOString();
    return updateCustomer(id, { is_active: false, deleted_at: now });
  }
}

// -------------------------------------------------------------
// CUSTOMER DOCUMENTS (PRIVATE SUPABASE BUCKET)
// -------------------------------------------------------------
export async function getCustomerDocuments(customerId: string): Promise<CustomerDocument[]> {
  assertBackendAccess();

  const { data, error } = await supabase.from('customer_documents').select('*').eq('customer_id', customerId).order('uploaded_at', { ascending: false });
  if (!error && data) {
    // Create short-lived authenticated signed URLs (120s) for private files
    const docsWithUrls = await Promise.all(
      data.map(async (doc: CustomerDocument) => {
        const { data: signedData } = await supabase.storage.from('customer-documents').createSignedUrl(doc.storage_path, 120);
        return { ...doc, signed_url: signedData?.signedUrl || null };
      })
    );
    return docsWithUrls;
  }
  if (error) throw new Error('Supabase get documents failed: ' + error.message);

  return [];
}

export async function getDocumentSignedUrl(storagePath: string): Promise<string | null> {
  assertBackendAccess();
  const { data } = await supabase.storage.from('customer-documents').createSignedUrl(storagePath, 120);
  return data?.signedUrl || null;
}

async function validateFileMagicBytes(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 12);
    const buf = new Uint8Array(await slice.arrayBuffer());
    if (buf.length < 4) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    // PDF: %PDF-
    if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return true;
    // WEBP: RIFF....WEBP
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function uploadCustomerDocument(customerId: string, file: File, docType: DocumentType): Promise<CustomerDocument> {
  assertBackendAccess();
  if (!customerId || !isValidUUID(customerId)) {
    throw new Error('Valid customer ID is required.');
  }
  if (!file) {
    throw new Error('File to upload is required.');
  }

  // Validate allowed file formats & extensions (PDF, JPG, JPEG, PNG, WEBP)
  const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
  const sanitizedOriginalName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140) || 'document';
  const fileExt = sanitizedOriginalName.split('.').pop()?.toLowerCase() || '';

  const allowedMimes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'application/pdf',
  ];

  if (!allowedExts.includes(fileExt) || (file.type && !allowedMimes.includes(file.type.toLowerCase()))) {
    throw new Error(`Unsupported file type (.${fileExt}). Please upload a valid document or image (PDF, JPG, PNG, WEBP).`);
  }

  // Max 10 MB limit matching private bucket policy
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('File size must be between 1 byte and 10MB.');
  }

  const validMagic = await validateFileMagicBytes(file);
  if (!validMagic) {
    throw new Error('File content does not match an allowed image (JPEG/PNG/WEBP) or PDF format.');
  }

  const safeExt = allowedExts.includes(fileExt) ? fileExt : 'bin';
  const filePath = `${customerId}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${safeExt}`;
  const now = new Date().toISOString();

  const { error: uploadErr } = await supabase.storage.from('customer-documents').upload(filePath, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  if (uploadErr) throw new Error('Supabase Storage upload failed: ' + uploadErr.message);

  const { data, error } = await supabase
    .from('customer_documents')
    .insert({
      customer_id: customerId,
      document_type: docType,
      storage_path: filePath,
      original_filename: sanitizedOriginalName,
      mime_type: file.type || 'application/octet-stream',
      file_size: file.size,
      uploaded_at: now,
    })
    .select()
    .single();

  if (!error && data) {
    await logAudit('Document Uploaded', 'customer_documents', data.id, {
      docType,
      fileSize: file.size,
      customerId,
    });
    return data as CustomerDocument;
  }
  if (error) {
    // Clean up orphaned storage file if DB insert failed
    await supabase.storage.from('customer-documents').remove([filePath]).catch(() => {});
    throw new Error('Supabase customer_documents insert failed: ' + error.message);
  }

  throw new Error('Document upload failed.');
}

export async function deleteCustomerDocument(docId: string, storagePath: string): Promise<void> {
  assertBackendAccess();
  if (!docId) throw new Error('Valid document ID is required.');

  // Verify document existence before removal
  const { data: doc } = await supabase.from('customer_documents').select('*').eq('id', docId).single();
  const actualPath = storagePath || doc?.storage_path;

  // Safe recoverable order: Delete database record first so that failure preserves the Storage file
  const { error: deleteTableErr } = await supabase.from('customer_documents').delete().eq('id', docId);
  if (deleteTableErr) throw new Error('Failed to delete document record from table: ' + deleteTableErr.message);

  let storageError: string | null = null;
  if (actualPath) {
    const { error: removeStorageErr } = await supabase.storage.from('customer-documents').remove([actualPath]);
    if (removeStorageErr) {
      storageError = removeStorageErr.message;
      console.warn('Storage remove object warning (DB record was removed):', removeStorageErr.message);
    }
  }

  await logAudit('Document Deleted', 'customer_documents', docId, {
    docType: doc?.document_type,
    customerId: doc?.customer_id,
    storageWarning: storageError || undefined,
  });
}

// -------------------------------------------------------------
// PURCHASES & SALES
// -------------------------------------------------------------
export async function getPurchases(params?: { customerId?: string; search?: string }): Promise<Purchase[]> {
  assertBackendAccess();
  const { customerId, search } = params || {};

  let query = supabase.from('purchases').select('*, customer:customers(*), items:purchase_items(*, cylinder_type:cylinder_types(*))').order('purchase_date', { ascending: false });
  if (customerId) query = query.eq('customer_id', customerId);
  const { data, error } = await query;
  if (!error && data) {
    let list = data as Purchase[];
    if (search && search.trim()) {
      const term = search.trim().toLowerCase();
      list = list.filter((p) => {
        const codeMatch = p.purchase_code?.toLowerCase().includes(term);
        const nameMatch = p.customer?.name?.toLowerCase().includes(term);
        const custCodeMatch = p.customer?.customer_code?.toLowerCase().includes(term);
        const phoneMatch = p.customer?.phone?.toLowerCase().includes(term);
        const notesMatch = p.notes?.toLowerCase().includes(term);
        return codeMatch || nameMatch || custCodeMatch || phoneMatch || notesMatch;
      });
    }
    return list;
  }
  if (error) throw new Error('Supabase query purchases failed: ' + error.message);

  return [];
}

export async function getPurchaseById(id: string): Promise<Purchase | null> {
  assertBackendAccess();
  if (!id || !isValidUUID(id)) return null;
  const { data, error } = await supabase
    .from('purchases')
    .select('*, customer:customers(*), items:purchase_items(*, cylinder_type:cylinder_types(*)), payments(*), deposits(*)')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error('Supabase query purchase by ID failed: ' + error.message);
  return data as Purchase | null;
}

export async function createPurchase(payload: {
  customer_id: string;
  purchase_date: string;
  items: { cylinder_type_id: string; quantity: number; unit_price: number }[];
  discount_amount?: number;
  tax_amount?: number;
  deposit_amount?: number;
  deposit_payment_method?: 'cash' | 'upi' | 'bank_transfer' | 'other';
  payment_amount?: number;
  payment_method?: 'cash' | 'upi' | 'bank_transfer' | 'other';
  delivery_status?: 'pending' | 'delivered';
  notes?: string;
  empty_return_quantity?: number;
  empty_return_type_id?: string;
  empty_return_type_name?: string;
  allow_negative_stock?: boolean;
  idempotency_key?: string;
}): Promise<Purchase> {
  assertBackendAccess();

  // 1. Authoritative Backend Customer Validation
  const customer = await getCustomerById(payload.customer_id);
  if (!customer) {
    throw new Error('Customer record not found.');
  }
  if (!isCustomerActive(customer)) {
    throw new Error('Customer is inactive or archived. Cannot create new sales for inactive customers.');
  }

  const idempotencyKey =
    payload.idempotency_key ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `SALE-${crypto.randomUUID()}`
      : `SALE-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  // 2a. Attempt V2 Atomic Sale + Inventory Ledger RPC execution
  try {
    const { data: v2Res, error: v2Err } = await supabase.rpc('create_sale_transaction_v2', {
      p_customer_id: payload.customer_id,
      p_purchase_date: payload.purchase_date,
      p_items: payload.items,
      p_discount_amount: Number(payload.discount_amount) || 0,
      p_tax_amount: Number(payload.tax_amount) || 0,
      p_deposit_amount: Number(payload.deposit_amount) || 0,
      p_deposit_payment_method: payload.deposit_payment_method || 'cash',
      p_payment_amount: Number(payload.payment_amount) || 0,
      p_payment_method: payload.payment_method || 'cash',
      p_delivery_status: payload.delivery_status || 'pending',
      p_notes: payload.notes || null,
      p_empty_return_quantity: Number(payload.empty_return_quantity) || 0,
      p_empty_return_type_id: isValidUUID(payload.empty_return_type_id) ? payload.empty_return_type_id : null,
      p_allow_negative_stock: Boolean(payload.allow_negative_stock),
      p_idempotency_key: idempotencyKey,
    });

    if (v2Err) {
      if (
        v2Err.message &&
        (v2Err.message.toLowerCase().includes('inactive') ||
          v2Err.message.toLowerCase().includes('insufficient') ||
          v2Err.message.toLowerCase().includes('access denied'))
      ) {
        throw new Error(v2Err.message);
      }
      if (v2Err.code !== '42883' && v2Err.code !== 'PGRST202') {
        console.warn('RPC create_sale_transaction_v2 notice:', v2Err.message);
      }
    } else if (v2Res && (v2Res as any).purchase_id) {
      const createdPurchase = await getPurchaseById((v2Res as any).purchase_id);
      if (createdPurchase) return createdPurchase;
    }
  } catch (v2Ex: any) {
    if (
      v2Ex?.message &&
      (v2Ex.message.toLowerCase().includes('inactive') ||
        v2Ex.message.toLowerCase().includes('insufficient') ||
        v2Ex.message.toLowerCase().includes('access denied'))
    ) {
      throw v2Ex;
    }
  }

  // 2b. Attempt V1 atomic PostgreSQL RPC execution if V2 not yet deployed
  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('create_sale_transaction', {
      p_customer_id: payload.customer_id,
      p_purchase_date: payload.purchase_date,
      p_items: payload.items,
      p_deposit_amount: Number(payload.deposit_amount) || 0,
      p_deposit_payment_method: payload.deposit_payment_method || 'cash',
      p_payment_amount: Number(payload.payment_amount) || 0,
      p_payment_method: payload.payment_method || 'cash',
      p_delivery_status: payload.delivery_status || 'pending',
      p_notes: payload.notes || null,
      p_empty_return_quantity: Number(payload.empty_return_quantity) || 0,
      p_empty_return_type_id: isValidUUID(payload.empty_return_type_id) ? payload.empty_return_type_id : null,
      p_empty_return_type_name: payload.empty_return_type_name || null,
    });

    if (rpcErr) {
      if (rpcErr.message && rpcErr.message.toLowerCase().includes('inactive')) {
        throw new Error(rpcErr.message);
      }
      if (rpcErr.code !== '42883' && rpcErr.code !== 'PGRST202') {
        console.warn('RPC create_sale_transaction notice, falling back:', rpcErr.message);
      }
    } else if (rpcRes && (rpcRes as any).purchase_id) {
      const createdPurchase = await getPurchaseById((rpcRes as any).purchase_id);
      if (createdPurchase) return createdPurchase;
    }
  } catch (rpcEx: any) {
    if (rpcEx.message && rpcEx.message.toLowerCase().includes('inactive')) {
      throw rpcEx;
    }
  }

  // 3. Fallback client-orchestrated execution with enforced active-customer checks
  let totalGas = 0;
  const itemsPrepared = payload.items.map((i) => {
    const total = Math.round(i.quantity * i.unit_price * 100) / 100;
    totalGas += total;
    return {
      cylinder_type_id: i.cylinder_type_id,
      quantity: i.quantity,
      unit_price: i.unit_price,
      total_price: total,
    };
  });
  totalGas = Math.max(0, totalGas + (Number(payload.tax_amount) || 0) - (Number(payload.discount_amount) || 0));

  // Combine notes with empty return info if provided
  let combinedNotes = (payload.notes || '').trim();
  if (payload.empty_return_quantity && payload.empty_return_quantity > 0) {
    const sizeClean = (payload.empty_return_type_name || '12KG').toUpperCase().replace(/\s+/g, '');
    const emptyTag = `Empty - ${payload.empty_return_quantity} (${sizeClean})`;
    if (!combinedNotes.includes(emptyTag)) {
      combinedNotes = combinedNotes ? `${combinedNotes} | ${emptyTag}` : emptyTag;
    }
  }

  const { data: purData, error: purErr } = await supabase
    .from('purchases')
    .insert({
      customer_id: payload.customer_id,
      purchase_date: payload.purchase_date,
      total_gas_amount: totalGas,
      notes: combinedNotes || null,
    })
    .select()
    .single();

  if (!purErr && purData) {
    const itemsToInsert = itemsPrepared.map((i) => ({ ...i, purchase_id: purData.id }));
    const { error: itemsErr } = await supabase.from('purchase_items').insert(itemsToInsert);
    if (itemsErr) console.error('Error inserting purchase items:', itemsErr);

    // Deposit record (tracked separately from gas sales)
    if (payload.deposit_amount && payload.deposit_amount > 0) {
      await createDeposit({
        customer_id: payload.customer_id,
        purchase_id: purData.id,
        amount: payload.deposit_amount,
        status: 'held',
        payment_method: payload.deposit_payment_method || 'cash',
        transaction_date: payload.purchase_date,
        notes: 'Deposit for purchase ' + purData.purchase_code,
      });
    }

    // Payment record
    if (payload.payment_amount && payload.payment_amount > 0) {
      const isFull = payload.payment_amount >= totalGas;
      await createPayment({
        customer_id: payload.customer_id,
        purchase_id: purData.id,
        amount: payload.payment_amount,
        payment_method: payload.payment_method || 'cash',
        payment_date: payload.purchase_date,
        status: isFull ? 'paid' : 'partial',
        notes: 'Payment for purchase ' + purData.purchase_code,
      });
    }

    // Delivery record
    const address = customer ? [customer.street, customer.area1, customer.area2, customer.city].filter(Boolean).join(', ') : 'Customer Address';
    await createDelivery({
      customer_id: payload.customer_id,
      purchase_id: purData.id,
      delivery_date: payload.purchase_date,
      delivery_address: address,
      latitude: customer?.latitude || undefined,
      longitude: customer?.longitude || undefined,
      status: payload.delivery_status === 'delivered' ? 'delivered' : 'pending',
      notes: 'Delivery for purchase ' + purData.purchase_code,
      items: itemsPrepared.map((i) => ({ cylinder_type_id: i.cylinder_type_id, quantity: i.quantity })),
    });

    // Record returned empty cylinders into cylinder_movements if provided
    if (payload.empty_return_quantity && payload.empty_return_quantity > 0) {
      try {
        const returnTypeId = payload.empty_return_type_id || itemsPrepared[0]?.cylinder_type_id;
        if (returnTypeId) {
          const typeName = payload.empty_return_type_name || '12 kg';
          await supabase.from('cylinder_movements').insert({
            customer_id: payload.customer_id,
            movement_type: 'returned',
            movement_date: new Date().toISOString(),
            notes: `Returned ${payload.empty_return_quantity} cylinders (${typeName}): Refill return for purchase ${purData.purchase_code}`,
          });
        }
      } catch (movErr) {
        console.warn('Non-blocking: could not insert cylinder return movement:', movErr);
      }
    }

    await logAudit('Purchase Created', 'purchases', purData.id, { code: purData.purchase_code, totalGas });
    return purData as Purchase;
  }
  if (purErr) throw new Error('Supabase create purchase failed: ' + purErr.message);

  throw new Error('Purchase creation failed.');
}

/**
 * Safely updates the business purchase_date of an existing purchase.
 * Preserves the purchase ID, purchase code, and immutable created_at timestamp.
 */
export async function updatePurchaseDate(purchaseId: string, newPurchaseDate: string): Promise<Purchase> {
  assertBackendAccess();
  if (!purchaseId || !isValidUUID(purchaseId)) {
    throw new Error('Valid Purchase ID is required.');
  }
  if (!newPurchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(newPurchaseDate)) {
    throw new Error('Valid purchase date in YYYY-MM-DD format is required.');
  }

  // 1. Fetch current purchase to record previous business date
  const { data: existing, error: fetchErr } = await supabase
    .from('purchases')
    .select('purchase_code, purchase_date, created_at')
    .eq('id', purchaseId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Purchase record not found.');
  }

  const oldPurchaseDate = existing.purchase_date;
  const now = new Date().toISOString();

  // 2. Update only purchase_date and updated_at (preserving created_at, id, purchase_code, customer_id, etc.)
  const { data, error } = await supabase
    .from('purchases')
    .update({
      purchase_date: newPurchaseDate,
      updated_at: now,
    })
    .eq('id', purchaseId)
    .select('*, customer:customers(*), items:purchase_items(*, cylinder_type:cylinder_types(*))')
    .single();

  if (error) throw new Error('Failed to update purchase date in Supabase: ' + error.message);
  if (!data) throw new Error('Purchase record not found.');

  // 3. Log audit entry with old and new date
  await logAudit('Purchase Date Updated', 'purchases', purchaseId, {
    purchase_code: data.purchase_code,
    old_purchase_date: oldPurchaseDate,
    new_purchase_date: newPurchaseDate,
    created_at: existing.created_at,
  });

  return data as Purchase;
}

/**
 * Safely deletes a customer purchase record and its associated items.
 * Cleans up linked delivery and transaction records created for this purchase.
 */
export async function deletePurchase(purchaseId: string): Promise<{ success: boolean; message: string }> {
  assertBackendAccess();
  if (!purchaseId || !isValidUUID(purchaseId)) {
    throw new Error('Valid Purchase ID is required.');
  }

  // 1. Fetch existing purchase record for verification and audit logging
  const { data: purchase, error: fetchErr } = await supabase
    .from('purchases')
    .select('*, customer:customers(name)')
    .eq('id', purchaseId)
    .single();

  if (fetchErr || !purchase) {
    throw new Error('Purchase record not found or already deleted.');
  }

  const purchaseCode = purchase.purchase_code || 'Unknown';
  const customerName = (purchase.customer as any)?.name || 'Unknown Customer';

  // 2. Perform atomic transactional cascade deletion using server-side RPC
  const { error: rpcErr } = await supabase.rpc('remove_customer_purchase', {
    p_purchase_id: purchaseId,
  });

  if (rpcErr) {
    // If RPC does not exist in legacy environments (code 42883 or PGRST202), execute controlled fallback
    if (rpcErr.code === '42883' || rpcErr.code === 'PGRST202') {
      const { error: itemsErr } = await supabase.from('purchase_items').delete().eq('purchase_id', purchaseId);
      if (itemsErr) console.warn('Warning deleting purchase items:', itemsErr.message);
      await supabase.from('deposits').delete().eq('purchase_id', purchaseId);
      await supabase.from('payments').delete().eq('purchase_id', purchaseId);
      await supabase.from('deliveries').delete().eq('purchase_id', purchaseId);
      const { error: delErr } = await supabase.from('purchases').delete().eq('id', purchaseId);
      if (delErr) throw new Error('Failed to delete purchase from Supabase: ' + delErr.message);
    } else {
      throw new Error('Failed to delete purchase: ' + rpcErr.message);
    }
  }

  // 5. Record audit log
  await logAudit('Purchase Deleted', 'purchases', purchaseId, {
    purchase_code: purchaseCode,
    customer_id: purchase.customer_id,
    customer_name: customerName,
    total_gas_amount: purchase.total_gas_amount,
    purchase_date: purchase.purchase_date,
  });

  return {
    success: true,
    message: `Purchase ${purchaseCode} deleted successfully.`,
  };
}

/**
 * Cancels / reverses a customer sale and automatically reverses its inventory ledger movements.
 */
export async function cancelCustomerSale(purchaseId: string, reason?: string): Promise<{ success: boolean }> {
  assertBackendAccess();
  if (!purchaseId || !isValidUUID(purchaseId)) {
    throw new Error('Valid Purchase ID is required.');
  }

  const { data, error } = await supabase.rpc('cancel_sale_transaction_v2', {
    p_purchase_id: purchaseId,
    p_reason: reason?.trim() || null,
  });

  if (!error && data) {
    return { success: true };
  }

  if (error && error.code !== '42883' && error.code !== 'PGRST202') {
    throw new Error(error.message);
  }

  // Fallback when V2 RPC is not yet deployed: update status + delivery cancellation
  const { data: existing } = await supabase
    .from('purchases')
    .select('purchase_code, total_gas_amount, notes')
    .eq('id', purchaseId)
    .single();

  if (!existing) throw new Error('Sale record not found.');

  await supabase
    .from('purchases')
    .update({
      notes: [existing.notes, `CANCELLED: ${reason?.trim() || 'User cancelled'}`].filter(Boolean).join(' | '),
      updated_at: new Date().toISOString(),
    })
    .eq('id', purchaseId);

  await supabase
    .from('deliveries')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('purchase_id', purchaseId);

  await logAudit('SALE_CANCELLED_FALLBACK', 'purchases', purchaseId, {
    purchase_code: existing.purchase_code,
    reason: reason || 'Cancelled',
  });

  return { success: true };
}

// -------------------------------------------------------------
// DEPOSITS (TRACKED SEPARATELY FROM GAS REVENUE)
// -------------------------------------------------------------
export async function getDeposits(customerId?: string): Promise<Deposit[]> {
  assertBackendAccess();

  let query = supabase.from('deposits').select('*, customer:customers(*)').order('transaction_date', { ascending: false });
  if (customerId) query = query.eq('customer_id', customerId);
  const { data, error } = await query;
  if (!error && data) return data as Deposit[];
  if (error) throw new Error('Supabase query deposits failed: ' + error.message);

  return [];
}

export async function createDeposit(payload: Omit<Deposit, 'id' | 'created_at'>): Promise<Deposit> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const { data, error } = await supabase.from('deposits').insert({ ...payload, created_at: now }).select().single();
  if (!error && data) {
    await logAudit('Deposit Recorded', 'deposits', data.id, { amount: payload.amount, status: payload.status });
    return data as Deposit;
  }
  if (error) throw new Error('Supabase create deposit failed: ' + error.message);

  throw new Error('Deposit creation failed.');
}

// -------------------------------------------------------------
// PAYMENTS & OUTSTANDING
// -------------------------------------------------------------
export async function getPayments(customerId?: string): Promise<Payment[]> {
  assertBackendAccess();

  let query = supabase.from('payments').select('*, customer:customers(*)').order('payment_date', { ascending: false });
  if (customerId) query = query.eq('customer_id', customerId);
  const { data, error } = await query;
  if (!error && data) return data as Payment[];
  if (error) throw new Error('Supabase query payments failed: ' + error.message);

  return [];
}

export async function createPayment(payload: Omit<Payment, 'id' | 'created_at'>): Promise<Payment> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const { data, error } = await supabase.from('payments').insert({ ...payload, created_at: now }).select().single();
  if (!error && data) {
    await logAudit('Payment Recorded', 'payments', data.id, { amount: payload.amount, method: payload.payment_method });
    return data as Payment;
  }
  if (error) throw new Error('Supabase create payment failed: ' + error.message);

  throw new Error('Payment creation failed.');
}

// Dynamic Outstanding calculation per customer
// Outstanding = Total Gas Purchases Amount - Total Payments Applied
export async function getCustomerFinancials(customerId: string): Promise<{
  totalGasPurchases: number;
  totalPayments: number;
  outstanding: number;
  depositHeld: number;
  totalCylindersPurchased: number;
  lastPurchaseDate?: string;
}> {
  const purchases = await getPurchases({ customerId });
  const payments = await getPayments(customerId);
  const deposits = await getDeposits(customerId);

  const totalGasPurchases = purchases.reduce((acc, p) => acc + (p.total_gas_amount || 0), 0);
  const totalPayments = payments.reduce((acc, p) => acc + (p.amount || 0), 0);
  const outstanding = Math.max(0, totalGasPurchases - totalPayments);

  const depositHeld = deposits.reduce((acc, d) => {
    if (d.status === 'held' || d.status === 'given') return acc + d.amount;
    if (d.status === 'refunded' || d.status === 'adjusted') return acc - d.amount;
    return acc;
  }, 0);

  let totalCylindersPurchased = 0;
  purchases.forEach((p) => {
    p.items?.forEach((i) => {
      totalCylindersPurchased += i.quantity;
    });
  });

  const lastPurchaseDate = purchases.length > 0 ? purchases[0].purchase_date : undefined;

  return {
    totalGasPurchases,
    totalPayments,
    outstanding,
    depositHeld: Math.max(0, depositHeld),
    totalCylindersPurchased,
    lastPurchaseDate,
  };
}

// -------------------------------------------------------------
// CYLINDER INVENTORY & MOVEMENT
// -------------------------------------------------------------
export async function getCylinders(statusFilter?: CylinderStatus): Promise<Cylinder[]> {
  assertBackendAccess();

  let query = supabase.from('cylinders').select('*, cylinder_type:cylinder_types(*), current_customer:customers(*)');
  if (statusFilter) query = query.eq('status', statusFilter);
  const { data, error } = await query;
  if (!error && data) return data as Cylinder[];
  if (error) throw new Error('Supabase query cylinders failed: ' + error.message);

  return [];
}

export async function recordCylinderReturn(payload: {
  customer_id: string;
  cylinder_type_id: string;
  quantity: number;
  condition: 'good' | 'damaged' | 'needs_inspection';
  return_date?: string;
  notes?: string;
  idempotency_key?: string;
}): Promise<void> {
  assertBackendAccess();
  const qtyToReturn = Math.max(1, Math.floor(Number(payload.quantity)));
  const returnDate = payload.return_date || new Date().toISOString().split('T')[0];

  // Try atomic V2 RPC first (writes cylinder_movements + inventory_ledger + audit_logs)
  const { error: rpcErr } = await supabase.rpc('record_cylinder_return_v2', {
    p_customer_id: payload.customer_id,
    p_cylinder_type_id: payload.cylinder_type_id,
    p_quantity: qtyToReturn,
    p_condition: payload.condition === 'damaged' ? 'damaged' : 'empty',
    p_return_date: returnDate,
    p_notes: payload.notes?.trim() || null,
    p_idempotency_key: payload.idempotency_key || null,
  });

  if (!rpcErr) return;

  if (rpcErr.code !== '42883' && rpcErr.code !== 'PGRST202') {
    throw new Error(rpcErr.message);
  }

  // Fallback for pre-V2 DB: check holding per cylinder_type_id and include type name in notes
  const { data: cylType } = await supabase
    .from('cylinder_types')
    .select('name')
    .eq('id', payload.cylinder_type_id)
    .single();
  const typeLabel = cylType?.name || 'Cylinder';

  const { data: purchases } = await supabase
    .from('purchases')
    .select('id, items:purchase_items(*)')
    .eq('customer_id', payload.customer_id);

  let totalPurchased = 0;
  (purchases || []).forEach((p: any) => {
    p.items?.forEach((it: any) => {
      if (it.cylinder_type_id === payload.cylinder_type_id) {
        totalPurchased += it.quantity;
      }
    });
  });

  const { data: priorMovements } = await supabase
    .from('cylinder_movements')
    .select('*')
    .eq('customer_id', payload.customer_id)
    .eq('movement_type', 'returned');

  let totalReturned = 0;
  (priorMovements || []).forEach((m: any) => {
    const matchesType =
      m.cylinder_type_id === payload.cylinder_type_id ||
      m.notes?.toLowerCase().includes(typeLabel.toLowerCase());
    if (matchesType) {
      const qtyMatch = m.notes?.match(/Returned\s+(\d+)\s+cylinders/i);
      totalReturned += qtyMatch ? parseInt(qtyMatch[1], 10) : (m.quantity || 1);
    }
  });

  const activeHolding = Math.max(0, totalPurchased - totalReturned);
  if (qtyToReturn > activeHolding) {
    throw new Error(`Cannot return ${qtyToReturn} ${typeLabel} cylinders. Customer only holds ${activeHolding} on record.`);
  }

  const { error } = await supabase.from('cylinder_movements').insert({
    customer_id: payload.customer_id,
    movement_type: 'returned',
    movement_date: `${returnDate}T12:00:00Z`,
    notes: `Returned ${qtyToReturn} cylinders (${typeLabel}, ${payload.condition}): ${payload.notes || ''}`,
  });
  if (error) throw new Error('Supabase cylinder_movements insert failed: ' + error.message);

  await logAudit('Cylinder Returned', 'cylinders', payload.customer_id, { ...payload, typeLabel });
}

export async function recordInventoryAdjustment(payload: {
  cylinder_type_id: string;
  stock_bucket: 'full' | 'empty' | 'damaged';
  quantity_delta: number;
  adjustment_date: string;
  reason: string;
  allow_negative?: boolean;
  idempotency_key?: string;
}): Promise<void> {
  assertBackendAccess();
  const { error } = await supabase.rpc('record_inventory_adjustment_v2', {
    p_cylinder_type_id: payload.cylinder_type_id,
    p_stock_bucket: payload.stock_bucket,
    p_quantity_delta: payload.quantity_delta,
    p_adjustment_date: payload.adjustment_date,
    p_reason: payload.reason,
    p_allow_negative: Boolean(payload.allow_negative),
    p_idempotency_key: payload.idempotency_key || null,
  });
  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('Inventory adjustment requires applying the V2 database migration (20261202000002).');
    }
    throw new Error(error.message);
  }
}

export async function reconcileInventoryCutover(payload: {
  cutover_date: string;
  reason: string;
  idempotency_key?: string;
  balances: Array<{
    cylinder_type_id: string;
    physical_full: number;
    physical_empty: number;
    physical_damaged: number;
  }>;
}): Promise<{ success: boolean; applied_count: number; deduplicated_count?: number }> {
  assertBackendAccess();
  const { data, error } = await supabase.rpc('reconcile_inventory_cutover_v2', {
    p_cutover_date: payload.cutover_date,
    p_balances: payload.balances,
    p_reason: payload.reason,
    p_idempotency_key: payload.idempotency_key || null,
  });
  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('Cutover reconciliation requires applying the V2 cutover migration (20261209000002).');
    }
    throw new Error(error.message);
  }
  return data as { success: boolean; applied_count: number; deduplicated_count?: number };
}

// -------------------------------------------------------------
// INVENTORY OPENING BALANCES (NORMALIZED SUPABASE AUTHORITATIVE TABLE)
// -------------------------------------------------------------

/**
 * Retrieves all inventory opening balance records from Supabase.
 */
export async function getInventoryOpeningBalances(): Promise<InventoryOpeningBalance[]> {
  assertBackendAccess();

  const { data, error } = await supabase
    .from('inventory_opening_balances')
    .select('*, cylinder_type:cylinder_types(*)')
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error('Supabase getInventoryOpeningBalances failed: ' + error.message);
  }

  return (data || []) as InventoryOpeningBalance[];
}

/**
 * Persists inventory opening balances atomically in Supabase via RPC or direct update with audit logging.
 */
export async function updateInventoryOpeningBalances(
  updates: Array<{
    cylinder_type_id: string;
    opening_full_quantity: number;
    opening_empty_quantity?: number;
    opening_damaged_quantity?: number;
  }>
): Promise<InventoryOpeningBalance[]> {
  assertBackendAccess();

  if (!updates || updates.length === 0) {
    throw new Error('No balance updates provided.');
  }

  // Validate non-negative whole integers without imposing transaction-minimum restrictions
  for (const item of updates) {
    if (!item.cylinder_type_id || !isValidUUID(item.cylinder_type_id)) {
      throw new Error(`Invalid cylinder type ID: ${item.cylinder_type_id}`);
    }
    const checkInt = (raw: unknown, label: string) => {
      const qty = Number(raw);
      if (isNaN(qty) || !isFinite(qty) || qty < 0 || !Number.isInteger(qty) || qty > 2147483647) {
        throw new Error(`${label} must be a non-negative whole integer.`);
      }
    };
    checkInt(item.opening_full_quantity, 'Opening full quantity');
    if (item.opening_empty_quantity !== undefined) {
      checkInt(item.opening_empty_quantity, 'Opening empty quantity');
    }
    if (item.opening_damaged_quantity !== undefined) {
      checkInt(item.opening_damaged_quantity, 'Opening damaged quantity');
    }
  }

  // Try PostgreSQL RPC for atomic save + audit log
  const { data: rpcData, error: rpcError } = await supabase.rpc('update_inventory_opening_balances', {
    p_balances: updates,
  });

  if (!rpcError && rpcData) {
    notifyDataUpdated('opening_stock');
    return await getInventoryOpeningBalances();
  }

  if (rpcError) {
    console.warn('RPC update_inventory_opening_balances failed, attempting direct upsert:', rpcError.message);
    const results: InventoryOpeningBalance[] = [];
    for (const item of updates) {
      const rowPayload: Record<string, unknown> = {
        cylinder_type_id: item.cylinder_type_id,
        opening_full_quantity: item.opening_full_quantity,
        updated_at: new Date().toISOString(),
      };
      if (item.opening_empty_quantity !== undefined) {
        rowPayload.opening_empty_quantity = item.opening_empty_quantity;
      }
      if (item.opening_damaged_quantity !== undefined) {
        rowPayload.opening_damaged_quantity = item.opening_damaged_quantity;
      }

      const { data, error } = await supabase
        .from('inventory_opening_balances')
        .upsert(rowPayload, { onConflict: 'cylinder_type_id' })
        .select('*, cylinder_type:cylinder_types(*)')
        .single();

      if (error) {
        throw new Error('Failed to update opening balance: ' + error.message);
      }
      if (data) {
        await logAudit('opening_stock_updated', 'inventory_opening_balances', data.id, {
          cylinder_type_id: item.cylinder_type_id,
          new_opening_quantity: item.opening_full_quantity,
          new_opening_empty: item.opening_empty_quantity,
          new_opening_damaged: item.opening_damaged_quantity,
        });
        results.push(data as InventoryOpeningBalance);
      }
    }
    notifyDataUpdated('opening_stock');
    return results;
  }

  notifyDataUpdated('opening_stock');
  return await getInventoryOpeningBalances();
}

/**
 * Returns Asia/Kolkata YYYY-MM-DD string for today.
 */
export function getTodayKolkataDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Date-bounded Monthly Inventory & Continuous Carry-Forward Report.
 * Previous month closing stock automatically equals next month opening stock.
 */
export async function getMonthlyInventoryReport(
  startDate: string,
  endDate: string
): Promise<{ start_date: string; end_date: string; items: MonthlyInventoryItem[]; source: 'ledger_rpc' | 'computed_fallback' }> {
  assertBackendAccess();

  try {
    const { data, error } = await supabase.rpc('get_monthly_inventory_report', {
      p_start_date: startDate,
      p_end_date: endDate,
    });
    if (!error && data && Array.isArray(data.items)) {
      return {
        start_date: data.start_date || startDate,
        end_date: data.end_date || endDate,
        items: data.items as MonthlyInventoryItem[],
        source: 'ledger_rpc',
      };
    }
    if (error && error.code !== '42883' && error.code !== 'PGRST202') {
      throw new Error(error.message);
    }
  } catch (err: any) {
    if (err?.message?.includes('Access denied') || err?.message?.includes('End date')) {
      throw err;
    }
  }

  // Fallback computation from existing tables strictly by transaction date (never resetting monthly)
  const [types, purchases, deliveries, openingBalances, suppPurchases, movementsRes] = await Promise.all([
    getCylinderTypes(),
    getPurchases(),
    getDeliveries(),
    getInventoryOpeningBalances(),
    getSupplierPurchases().catch(() => []),
    supabase.from('cylinder_movements').select('*').eq('movement_type', 'returned'),
  ]);

  const movements = movementsRes.data || [];

  return computeMonthlyInventoryFromDatasets({
    startDate,
    endDate,
    types,
    purchases,
    deliveries,
    openingBalances,
    suppPurchases,
    movements,
  });
}

export function computeMonthlyInventoryFromDatasets(input: {
  startDate: string;
  endDate: string;
  types: CylinderType[];
  purchases: Purchase[];
  deliveries: Delivery[];
  openingBalances: InventoryOpeningBalance[];
  suppPurchases: Awaited<ReturnType<typeof getSupplierPurchases>>;
  movements: Array<{
    cylinder_type_id?: string | null;
    movement_date?: string | null;
    notes?: string | null;
    quantity?: number | null;
    movement_type?: string | null;
  }>;
}): { start_date: string; end_date: string; items: MonthlyInventoryItem[]; source: 'computed_fallback' } {
  const { startDate, endDate, types, purchases, deliveries, openingBalances, suppPurchases, movements } = input;

  const items: MonthlyInventoryItem[] = types.map((type) => {
    const openingRec = openingBalances.find((b) => b.cylinder_type_id === type.id);
    const baseFull = openingRec ? openingRec.opening_full_quantity : 0;
    const baseEmpty = openingRec?.opening_empty_quantity ?? 0;
    const baseDamaged = openingRec?.opening_damaged_quantity ?? 0;
    const baseCustomerHeld = openingRec?.opening_customer_held_quantity ?? 0;

    let priorSuppIn = 0;
    let periodSuppIn = 0;
    let priorEmptyToSup = 0;
    let periodEmptyToSup = 0;

    suppPurchases
      .filter((sp) => sp.status === 'confirmed' && sp.invoice_date <= endDate)
      .forEach((sp) => {
        sp.items?.forEach((it) => {
          if (it.cylinder_type_id === type.id) {
            const retQty = Number(it.empty_returned_qty) || 0;
            if (sp.invoice_date < startDate) {
              priorSuppIn += it.quantity;
              priorEmptyToSup += retQty;
            } else {
              periodSuppIn += it.quantity;
              periodEmptyToSup += retQty;
            }
          }
        });
      });

    let priorSold = 0;
    let periodSold = 0;
    purchases
      .filter((p) => p.status !== 'cancelled' && p.purchase_date <= endDate)
      .forEach((p) => {
        p.items?.forEach((it) => {
          if (it.cylinder_type_id === type.id) {
            if (p.purchase_date < startDate) {
              priorSold += it.quantity;
            } else {
              periodSold += it.quantity;
            }
          }
        });
      });

    let priorEmptyFromCust = 0;
    let periodEmptyFromCust = 0;
    movements.forEach((m: any) => {
      const mDate = String(m.movement_date || '').slice(0, 10);
      if (mDate > endDate) return;
      const matches =
        m.cylinder_type_id === type.id ||
        m.notes?.toLowerCase().includes(type.name.toLowerCase()) ||
        m.notes?.toLowerCase().includes(`${Math.round(type.weight_kg)}kg`) ||
        m.notes?.toLowerCase().includes(`${Math.round(type.weight_kg)} kg`);
      if (!matches) return;
      const qtyMatch = m.notes?.match(/Returned\s+(\d+)\s+cylinders/i);
      const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : (m.quantity || 1);
      if (mDate < startDate) {
        priorEmptyFromCust += qty;
      } else {
        periodEmptyFromCust += qty;
      }
    });

    let inDeliveryQty = 0;
    deliveries.forEach((d) => {
      if (d.delivery_date <= endDate && (d.status === 'pending' || d.status === 'assigned' || d.status === 'out_for_delivery')) {
        d.items?.forEach((it) => {
          if (it.cylinder_type_id === type.id) {
            inDeliveryQty += it.quantity;
          }
        });
      }
    });

    const opening_full = baseFull + priorSuppIn - priorSold;
    const opening_empty = baseEmpty + priorEmptyFromCust - priorEmptyToSup;
    const opening_customer_held = Math.max(0, baseCustomerHeld + priorSold - priorEmptyFromCust);

    const closing_full = opening_full + periodSuppIn - periodSold;
    const closing_empty = opening_empty + periodEmptyFromCust - periodEmptyToSup;
    const closing_customer_held = Math.max(0, opening_customer_held + periodSold - periodEmptyFromCust);

    return {
      cylinder_type_id: type.id,
      name: type.name,
      weight_kg: type.weight_kg,
      default_price: type.default_price,
      opening_full,
      opening_empty,
      opening_damaged: baseDamaged,
      opening_customer_held,
      full_received: periodSuppIn,
      full_sold: periodSold,
      empty_from_customers: periodEmptyFromCust,
      empty_to_suppliers: periodEmptyToSup,
      damaged_delta: 0,
      adjustment_full_delta: 0,
      adjustment_empty_delta: 0,
      closing_full,
      closing_empty,
      closing_damaged: baseDamaged,
      closing_customer_held,
      pending_supplier_returns: 0,
      in_delivery_qty: inDeliveryQty,
    };
  });

  return {
    start_date: startDate,
    end_date: endDate,
    items,
    source: 'computed_fallback',
  };
}

/**
 * Queries inventory_ledger movement history (falls back to synthesized movements if V2 migration pending).
 */
export async function getInventoryLedgerHistory(params?: {
  startDate?: string;
  endDate?: string;
  cylinderTypeId?: string;
  limit?: number;
}): Promise<InventoryLedgerEntry[]> {
  assertBackendAccess();
  let q = supabase
    .from('inventory_ledger')
    .select('*, cylinder_type:cylinder_types(*)')
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(params?.limit ?? 150);

  if (params?.startDate) q = q.gte('transaction_date', params.startDate);
  if (params?.endDate) q = q.lte('transaction_date', params.endDate);
  if (params?.cylinderTypeId) q = q.eq('cylinder_type_id', params.cylinderTypeId);

  const { data, error } = await q;
  if (!error && data) {
    return data as InventoryLedgerEntry[];
  }

  // Fallback synthesized ledger from historical tables
  const [types, purchases, suppPurchases] = await Promise.all([
    getCylinderTypes(),
    getPurchases(),
    getSupplierPurchases().catch(() => []),
  ]);
  const typeMap = new Map(types.map((t) => [t.id, t]));
  const rows: InventoryLedgerEntry[] = [];

  suppPurchases
    .filter((sp) => sp.status === 'confirmed')
    .forEach((sp) => {
      if (params?.startDate && sp.invoice_date < params.startDate) return;
      if (params?.endDate && sp.invoice_date > params.endDate) return;
      sp.items?.forEach((it, idx) => {
        if (params?.cylinderTypeId && it.cylinder_type_id !== params.cylinderTypeId) return;
        rows.push({
          id: `fb-sp-${sp.id}-${idx}`,
          transaction_ref: sp.purchase_code,
          cylinder_type_id: it.cylinder_type_id,
          cylinder_type: typeMap.get(it.cylinder_type_id),
          source_module: 'supplier_purchase',
          source_id: sp.id,
          movement_type: 'supplier_purchase_in',
          transaction_date: sp.invoice_date,
          full_qty_delta: it.quantity,
          empty_qty_delta: 0,
          damaged_qty_delta: 0,
          customer_held_delta: 0,
          unit_cost: it.unit_price,
          notes: `Supplier purchase from ${sp.supplier_name}`,
          created_at: sp.created_at,
        });
      });
    });

  purchases
    .filter((p) => p.status !== 'cancelled')
    .forEach((p) => {
      if (params?.startDate && p.purchase_date < params.startDate) return;
      if (params?.endDate && p.purchase_date > params.endDate) return;
      p.items?.forEach((it, idx) => {
        if (params?.cylinderTypeId && it.cylinder_type_id !== params.cylinderTypeId) return;
        rows.push({
          id: `fb-sale-${p.id}-${idx}`,
          transaction_ref: p.purchase_code,
          cylinder_type_id: it.cylinder_type_id,
          cylinder_type: typeMap.get(it.cylinder_type_id),
          source_module: 'customer_sale',
          source_id: p.id,
          movement_type: 'customer_sale_out',
          transaction_date: p.purchase_date,
          full_qty_delta: -it.quantity,
          empty_qty_delta: 0,
          damaged_qty_delta: 0,
          customer_held_delta: it.quantity,
          unit_cost: it.unit_price,
          notes: `Sale to ${p.customer?.name || 'Customer'}`,
          created_at: p.created_at,
        });
      });
    });

  return rows
    .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
    .slice(0, params?.limit ?? 150);
}

// Dynamic breakdown of cylinder stock across all configured cylinder types
export async function getCylinderStockSummary(): Promise<CylinderStockSummary[]> {
  const today = getTodayKolkataDate();
  const report = await getMonthlyInventoryReport('2000-01-01', today);

  return report.items.map((item) => ({
    size: item.name,
    cylinder_type_id: item.cylinder_type_id,
    weight_kg: item.weight_kg,
    opening_balance: item.opening_full,
    opening_empty: item.opening_empty,
    opening_damaged: item.opening_damaged,
    available: item.closing_full,
    withCustomer: item.closing_customer_held,
    empty: item.closing_empty,
    damaged: item.closing_damaged,
    inDelivery: item.in_delivery_qty,
    pendingSupplierReturns: item.pending_supplier_returns,
    total: item.opening_full + item.full_received,
  }));
}

// -------------------------------------------------------------
// DELIVERIES & FIELD WORKFLOW
// -------------------------------------------------------------
export async function getDeliveries(params?: { status?: DeliveryStatus; date?: string; customerId?: string }): Promise<Delivery[]> {
  assertBackendAccess();
  const { status, date, customerId } = params || {};

  let query = supabase.from('deliveries').select('*, customer:customers(*), items:delivery_items(*, cylinder_type:cylinder_types(*))').order('delivery_date', { ascending: false });
  if (status) query = query.eq('status', status);
  if (date) query = query.eq('delivery_date', date);
  if (customerId) query = query.eq('customer_id', customerId);
  const { data, error } = await query;
  if (!error && data) return data as Delivery[];
  if (error) throw new Error('Supabase query deliveries failed: ' + error.message);

  return [];
}

export async function createDelivery(payload: {
  customer_id: string;
  purchase_id?: string;
  delivery_date: string;
  delivery_address: string;
  latitude?: number;
  longitude?: number;
  status?: DeliveryStatus;
  notes?: string;
  items?: { cylinder_type_id: string; quantity: number }[];
}): Promise<Delivery> {
  assertBackendAccess();

  const { data, error } = await supabase
    .from('deliveries')
    .insert({
      customer_id: payload.customer_id,
      purchase_id: payload.purchase_id,
      delivery_date: payload.delivery_date,
      delivery_address: payload.delivery_address,
      latitude: payload.latitude,
      longitude: payload.longitude,
      status: payload.status || 'pending',
      notes: payload.notes,
    })
    .select()
    .single();

  if (!error && data) {
    if (payload.items && payload.items.length > 0) {
      await supabase.from('delivery_items').insert(payload.items.map((i) => ({ ...i, delivery_id: data.id })));
    }
    await logAudit('Delivery Scheduled', 'deliveries', data.id, { code: data.delivery_code });
    return data as Delivery;
  }
  if (error) throw new Error('Supabase create delivery failed: ' + error.message);

  throw new Error('Delivery creation failed.');
}

export async function updateDeliveryStatus(id: string, newStatus: DeliveryStatus, notes?: string): Promise<Delivery> {
  assertBackendAccess();
  const now = new Date().toISOString();

  const { data, error } = await supabase.from('deliveries').update({ status: newStatus, notes, updated_at: now }).eq('id', id).select().single();
  if (!error && data) {
    await logAudit('Delivery Status Changed', 'deliveries', id, { newStatus });
    return data as Delivery;
  }
  if (error) throw new Error('Supabase update delivery status failed: ' + error.message);

  throw new Error('Delivery status update failed.');
}

// -------------------------------------------------------------
// DASHBOARD STATS & ANALYTICS
// -------------------------------------------------------------
export async function getDashboardStats(): Promise<DashboardStats> {
  assertBackendAccess();

  const todayStr = getTodayKolkataDate();
  const currentMonthPrefix = todayStr.substring(0, 7);

  const [
    totalRes,
    activeRes,
    indivRes,
    compRes,
    todayDelivRes,
    pendingDelivRes,
    purchasesRes,
    paymentsRes,
    depositsRes,
    supplierRes,
  ] = await Promise.all([
    supabase.from('customers').select('*', { count: 'exact', head: true }),
    supabase.from('customers').select('*', { count: 'exact', head: true }).eq('is_active', true).is('deleted_at', null),
    supabase.from('customers').select('*', { count: 'exact', head: true }).eq('customer_type', 'individual'),
    supabase.from('customers').select('*', { count: 'exact', head: true }).eq('customer_type', 'company'),
    supabase.from('deliveries').select('*', { count: 'exact', head: true }).eq('delivery_date', todayStr),
    supabase.from('deliveries').select('*', { count: 'exact', head: true }).in('status', ['pending', 'assigned', 'out_for_delivery']),
    supabase.from('purchases').select('*'),
    supabase.from('payments').select('amount'),
    supabase.from('deposits').select('amount, status'),
    supabase.from('supplier_purchases').select('total_amount, amount_paid, outstanding_amount, invoice_date, status'),
  ]);

  const totalCustomers = totalRes.count ?? 0;
  const activeCustomers = activeRes.count ?? 0;
  const individualCustomers = indivRes.count ?? 0;
  const companyCustomers = compRes.count ?? 0;
  const todaysDeliveries = todayDelivRes.count ?? 0;
  const pendingDeliveries = pendingDelivRes.count ?? 0;

  const purchases = (purchasesRes.data || []).filter((p: any) => p.status !== 'cancelled');
  const payments = paymentsRes.data || [];
  const deposits = depositsRes.data || [];
  const supplierPurchases = supplierRes.data || [];

  const thisMonthSales = purchases
    .filter((p) => p.purchase_date && p.purchase_date.startsWith(currentMonthPrefix))
    .reduce((sum, p) => sum + (Number(p.total_gas_amount) || 0), 0);

  const totalGasPurchasedAllTime = purchases.reduce((sum, p) => sum + (Number(p.total_gas_amount) || 0), 0);
  const totalPaidAllTime = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const outstandingPayments = Math.max(0, totalGasPurchasedAllTime - totalPaidAllTime);

  const totalDepositsHeld = Math.max(
    0,
    deposits.reduce((sum, d) => {
      if (d.status === 'held' || d.status === 'given') return sum + (Number(d.amount) || 0);
      if (d.status === 'refunded' || d.status === 'adjusted') return sum - (Number(d.amount) || 0);
      return sum;
    }, 0)
  );

  const supplierPurchasesMonth = supplierPurchases
    .filter((sp) => sp.status === 'confirmed' && sp.invoice_date && sp.invoice_date.startsWith(currentMonthPrefix))
    .reduce((sum, sp) => sum + (Number(sp.total_amount) || 0), 0);

  const supplierOutstanding = supplierPurchases
    .filter((sp) => sp.status === 'confirmed')
    .reduce((sum, sp) => sum + (Number(sp.outstanding_amount) || 0), 0);

  // Available cylinders query from stock summary (preserves negative deficits accurately)
  let availableCylinders = 0;
  try {
    const cylinderStock = await getCylinderStockSummary();
    availableCylinders = cylinderStock.reduce((sum, c) => sum + c.available, 0);
  } catch (e) {
    console.warn('Cylinder stock summary error in stats:', e);
  }

  return {
    totalCustomers,
    activeCustomers,
    individualCustomers,
    companyCustomers,
    todaysDeliveries,
    pendingDeliveries,
    thisMonthSales,
    outstandingPayments,
    totalDepositsHeld,
    availableCylinders,
    supplierPurchasesMonth,
    supplierOutstanding,
  };
}

// Customers due for follow-up (30+, 60+, 90+ days without purchase)
export async function getFollowUpCustomers(): Promise<{
  customer: Customer;
  daysSinceLastPurchase: number;
  lastPurchaseDate?: string;
}[]> {
  assertBackendAccess();

  const { customers } = await getCustomers({ activeOnly: true, limit: 1000 });
  const purchases = await getPurchases();

  const results: { customer: Customer; daysSinceLastPurchase: number; lastPurchaseDate?: string }[] = [];
  const nowMs = Date.now();

  for (const cust of customers) {
    const custPurchases = purchases.filter((p) => p.customer_id === cust.id);
    if (custPurchases.length === 0) {
      const createdMs = new Date(cust.created_at).getTime();
      const days = Math.floor((nowMs - createdMs) / (1000 * 60 * 60 * 24));
      if (days >= 30) {
        results.push({ customer: cust, daysSinceLastPurchase: days });
      }
    } else {
      const latestDateStr = custPurchases[0].purchase_date;
      const latestMs = new Date(latestDateStr).getTime();
      const days = Math.floor((nowMs - latestMs) / (1000 * 60 * 60 * 24));
      if (days >= 30) {
        results.push({ customer: cust, daysSinceLastPurchase: days, lastPurchaseDate: latestDateStr });
      }
    }
  }

  return results.sort((a, b) => b.daysSinceLastPurchase - a.daysSinceLastPurchase);
}

// -------------------------------------------------------------
// AUDIT LOGGING SERVICE
// -------------------------------------------------------------
export async function logAudit(action: string, entityType: string, entityId?: string, metadata?: Record<string, any>): Promise<void> {
  assertBackendAccess();
  const now = new Date().toISOString();

  try {
    await supabase.from('audit_logs').insert({
      action,
      entity_type: entityType,
      entity_id: entityId,
      metadata,
      created_at: now,
    });
  } catch (e) {
    console.warn('Audit logging warning:', e);
  }
}

export async function getAuditLogs(): Promise<AuditLog[]> {
  assertBackendAccess();

  const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(50);
  if (!error && data) return data as AuditLog[];

  return [];
}

// -------------------------------------------------------------
// CRM TIMELINE, NOTES & FOLLOW-UPS
// -------------------------------------------------------------
export async function getCustomerNotes(customerId: string): Promise<CustomerNote[]> {
  assertBackendAccess();

  const { data: noteData, error: noteErr } = await supabase
    .from('customer_notes')
    .select('*')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false });

  if (!noteErr && noteData && noteData.length > 0) {
    return noteData as CustomerNote[];
  }

  const { data, error } = await supabase.from('audit_logs').select('*').eq('entity_id', customerId).eq('action', 'customer_note_added').order('created_at', { ascending: false });
  if (!error && data) {
    return data.map((d) => ({
      id: d.id,
      customer_id: customerId,
      note: d.metadata?.note || '',
      created_by_name: d.metadata?.created_by_name || 'SRI SS Admin',
      created_at: d.created_at,
    }));
  }

  return [];
}

export async function addCustomerNote(customerId: string, note: string, createdByName: string = 'SRI SS Admin'): Promise<CustomerNote> {
  assertBackendAccess();
  const now = new Date().toISOString();
  const newNote: CustomerNote = {
    id: 'note-' + Date.now(),
    customer_id: customerId,
    note,
    created_by_name: createdByName,
    created_at: now,
  };

  const { data, error } = await supabase.from('customer_notes').insert({
    customer_id: customerId,
    note,
    created_by_name: createdByName,
  }).select().single();

  await logAudit('customer_note_added', 'customers', customerId, { note, created_by_name: createdByName });

  if (!error && data) {
    return data as CustomerNote;
  }

  return newNote;
}

export async function getCustomerTimeline(customerId: string): Promise<ActivityTimelineItem[]> {
  assertBackendAccess();

  const customer = await getCustomerById(customerId);
  if (!customer) return [];

  const [purchases, payments, deposits, deliveries, docs, notes] = await Promise.all([
    getPurchases({ customerId }),
    getPayments(customerId),
    getDeposits(customerId),
    getDeliveries({ customerId }),
    getCustomerDocuments(customerId),
    getCustomerNotes(customerId),
  ]);

  const timeline: ActivityTimelineItem[] = [];

  // Customer created
  timeline.push({
    id: `creation-${customer.id}`,
    date: customer.created_at,
    title: 'Customer Profile Registered',
    description: `Customer ${customer.name} (${customer.customer_code}) was registered in the system.`,
    type: 'customer_created',
  });

  // Customer edited if updated_at != created_at
  if (customer.updated_at && customer.updated_at !== customer.created_at) {
    timeline.push({
      id: `edit-${customer.id}-${customer.updated_at}`,
      date: customer.updated_at,
      title: 'Customer Profile Updated',
      description: 'Customer contact or location information was modified.',
      type: 'customer_updated',
    });
  }

  // Purchases
  purchases.forEach((p) => {
    timeline.push({
      id: `pur-${p.id}`,
      date: p.purchase_date || p.created_at,
      title: `Gas Cylinder Purchase (${p.purchase_code})`,
      description: `Purchased gas cylinders totaling ₹${p.total_gas_amount.toLocaleString('en-IN')}`,
      type: 'purchase',
      amount: p.total_gas_amount,
    });
  });

  // Payments
  payments.forEach((pay) => {
    timeline.push({
      id: `pay-${pay.id}`,
      date: pay.payment_date || pay.created_at,
      title: `Payment Received (${pay.payment_method.toUpperCase()})`,
      description: `Received payment of ₹${pay.amount.toLocaleString('en-IN')}`,
      type: 'payment',
      amount: pay.amount,
      status: pay.status,
    });
  });

  // Deposits
  deposits.forEach((dep) => {
    timeline.push({
      id: `dep-${dep.id}`,
      date: dep.transaction_date || dep.created_at,
      title: `Security Deposit (${dep.status.toUpperCase()})`,
      description: `Cylinder deposit of ₹${dep.amount.toLocaleString('en-IN')} via ${dep.payment_method.toUpperCase()}`,
      type: 'deposit',
      amount: dep.amount,
      status: dep.status,
    });
  });

  // Deliveries
  deliveries.forEach((del) => {
    timeline.push({
      id: `del-${del.id}`,
      date: del.delivery_date || del.created_at,
      title: `Delivery ${del.delivery_code} (${del.status.toUpperCase()})`,
      description: `Delivery scheduled to ${del.delivery_address}`,
      type: 'delivery',
      status: del.status,
    });
  });

  // Documents
  docs.forEach((doc) => {
    timeline.push({
      id: `doc-${doc.id}`,
      date: doc.uploaded_at,
      title: `Document Uploaded (${doc.document_type.toUpperCase()})`,
      description: `Uploaded document: ${doc.original_filename}`,
      type: 'document',
    });
  });

  // Notes
  notes.forEach((n) => {
    timeline.push({
      id: `note-${n.id}`,
      date: n.created_at,
      title: `Admin Note`,
      description: `${n.created_by_name || 'Admin'}: "${n.note}"`,
      type: 'note',
    });
  });

  // Sort newest first
  return timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}
