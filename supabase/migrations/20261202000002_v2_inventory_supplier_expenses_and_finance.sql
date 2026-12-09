-- ==============================================================================
-- SRI SS GAS AGENCY V2.0 — MIGRATION 02
-- Automated Cylinder Inventory Ledger, Monthly Carry-Forward,
-- Dynamic Supplier Purchases & Refundable Cylinder Deposits,
-- Atomic Sales V2 (Create/Edit/Cancel with Reversal),
-- Personal & Business Expenses, and Financial Reporting Engine.
-- Strictly non-destructive and backward-compatible.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. EXTEND OPENING BALANCES & CREATE INVENTORY LEDGER (PHASE 3)
-- ==============================================================================

ALTER TABLE public.inventory_opening_balances
  ADD COLUMN IF NOT EXISTS opening_empty_quantity integer NOT NULL DEFAULT 0 CHECK (opening_empty_quantity >= 0),
  ADD COLUMN IF NOT EXISTS opening_damaged_quantity integer NOT NULL DEFAULT 0 CHECK (opening_damaged_quantity >= 0),
  ADD COLUMN IF NOT EXISTS opening_customer_held_quantity integer NOT NULL DEFAULT 0 CHECK (opening_customer_held_quantity >= 0),
  ADD COLUMN IF NOT EXISTS effective_date date NOT NULL DEFAULT '2026-08-01';

CREATE TABLE IF NOT EXISTS public.inventory_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_ref text NOT NULL,
  cylinder_type_id uuid NOT NULL REFERENCES public.cylinder_types(id) ON DELETE RESTRICT,
  source_module text NOT NULL CHECK (
    source_module IN (
      'opening_balance',
      'supplier_purchase',
      'supplier_return',
      'customer_sale',
      'customer_return',
      'delivery',
      'adjustment',
      'reversal'
    )
  ),
  source_id uuid,
  movement_type text NOT NULL CHECK (
    movement_type IN (
      'opening_stock',
      'supplier_purchase_in',
      'supplier_empty_return',
      'customer_sale_out',
      'customer_empty_return',
      'customer_damaged_return',
      'customer_sale_reversal',
      'supplier_purchase_reversal',
      'damaged_mark',
      'damaged_repair',
      'adjustment_in',
      'adjustment_out',
      'customer_hold_adjustment'
    )
  ),
  transaction_date date NOT NULL DEFAULT CURRENT_DATE,
  full_qty_delta integer NOT NULL DEFAULT 0,
  empty_qty_delta integer NOT NULL DEFAULT 0,
  damaged_qty_delta integer NOT NULL DEFAULT 0,
  customer_held_delta integer NOT NULL DEFAULT 0,
  unit_cost numeric(12,2),
  idempotency_key text UNIQUE,
  reversal_of_id uuid REFERENCES public.inventory_ledger(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_ledger_type_date
  ON public.inventory_ledger(cylinder_type_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_source
  ON public.inventory_ledger(source_module, source_id);
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_reversal
  ON public.inventory_ledger(reversal_of_id);

ALTER TABLE public.inventory_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin access inventory_ledger" ON public.inventory_ledger;
CREATE POLICY "Admin access inventory_ledger"
  ON public.inventory_ledger
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Also allow cylinder_type_id on legacy cylinder_movements for backward compatibility
ALTER TABLE public.cylinder_movements
  ADD COLUMN IF NOT EXISTS cylinder_type_id uuid REFERENCES public.cylinder_types(id),
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;

-- ==============================================================================
-- 2. EXTEND PURCHASES (SALES) & SUPPLIER TABLES (PHASES 4, 5, 6)
-- ==============================================================================

ALTER TABLE public.purchases
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled', 'returned')),
  ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS return_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (return_amount >= 0),
  ADD COLUMN IF NOT EXISTS tax_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  ADD COLUMN IF NOT EXISTS idempotency_key text UNIQUE,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_reason text;

-- Idempotent historical backfill of verified existing transactions into inventory_ledger
INSERT INTO public.inventory_ledger (
  transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
  transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
  unit_cost, idempotency_key, notes, created_by, created_at
)
SELECT
  sp.purchase_code,
  spi.cylinder_type_id,
  'supplier_purchase',
  sp.id,
  'supplier_purchase_in',
  sp.invoice_date,
  spi.quantity,
  0,
  0,
  0,
  spi.unit_price,
  'BACKFILL_SPUR_' || spi.id::text,
  'Historical backfill from supplier purchase ' || sp.purchase_code,
  sp.created_by,
  COALESCE(sp.created_at, now())
FROM public.supplier_purchase_items spi
JOIN public.supplier_purchases sp ON sp.id = spi.supplier_purchase_id
WHERE sp.status = 'confirmed'
  AND NOT EXISTS (
    SELECT 1 FROM public.inventory_ledger il
    WHERE il.source_module = 'supplier_purchase'
      AND il.source_id = sp.id
      AND il.cylinder_type_id = spi.cylinder_type_id
  )
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO public.inventory_ledger (
  transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
  transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
  unit_cost, idempotency_key, notes, created_by, created_at
)
SELECT
  p.purchase_code,
  pi.cylinder_type_id,
  'customer_sale',
  p.id,
  'customer_sale_out',
  p.purchase_date,
  -pi.quantity,
  0,
  0,
  pi.quantity,
  pi.unit_price,
  'BACKFILL_SALE_' || pi.id::text,
  'Historical backfill from customer sale ' || p.purchase_code,
  p.created_by,
  COALESCE(p.created_at, now())
FROM public.purchase_items pi
JOIN public.purchases p ON p.id = pi.purchase_id
WHERE p.status <> 'cancelled'
  AND NOT EXISTS (
    SELECT 1 FROM public.inventory_ledger il
    WHERE il.source_module = 'customer_sale'
      AND il.source_id = p.id
      AND il.cylinder_type_id = pi.cylinder_type_id
  )
ON CONFLICT (idempotency_key) DO NOTHING;

-- Backfill legacy cylinder_movements where notes match cylinder size
INSERT INTO public.inventory_ledger (
  transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
  transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
  idempotency_key, notes, created_by, created_at
)
SELECT
  'CMOV-' || LEFT(cm.id::text, 8),
  COALESCE(
    cm.cylinder_type_id,
    (
      SELECT ct.id FROM public.cylinder_types ct
      WHERE LOWER(COALESCE(cm.notes, '')) LIKE '%' || LOWER(ct.name) || '%'
         OR LOWER(COALESCE(cm.notes, '')) LIKE '%' || ROUND(ct.weight_kg)::text || 'kg%'
         OR LOWER(COALESCE(cm.notes, '')) LIKE '%' || ROUND(ct.weight_kg)::text || ' kg%'
      ORDER BY ct.weight_kg DESC
      LIMIT 1
    )
  ),
  'customer_return',
  cm.id,
  'customer_empty_return',
  (cm.movement_date AT TIME ZONE 'Asia/Kolkata')::date,
  0,
  COALESCE(
    NULLIF((regexp_match(COALESCE(cm.notes, ''), 'Returned\s+(\d+)\s+cylinders', 'i'))[1], '')::integer,
    NULLIF((regexp_match(COALESCE(cm.notes, ''), 'Empty\s*-\s*(\d+)', 'i'))[1], '')::integer,
    cm.quantity,
    1
  ),
  0,
  -COALESCE(
    NULLIF((regexp_match(COALESCE(cm.notes, ''), 'Returned\s+(\d+)\s+cylinders', 'i'))[1], '')::integer,
    NULLIF((regexp_match(COALESCE(cm.notes, ''), 'Empty\s*-\s*(\d+)', 'i'))[1], '')::integer,
    cm.quantity,
    1
  ),
  'BACKFILL_CMOV_' || cm.id::text,
  COALESCE(cm.notes, 'Historical empty return'),
  cm.created_by,
  cm.movement_date
FROM public.cylinder_movements cm
WHERE cm.movement_type = 'returned'
  AND NOT EXISTS (
    SELECT 1 FROM public.inventory_ledger il
    WHERE il.source_module = 'customer_return'
      AND (
        il.source_id = cm.id
        OR (cm.reference_id IS NOT NULL AND il.source_id = cm.reference_id)
      )
  )
  AND COALESCE(
    cm.cylinder_type_id,
    (
      SELECT ct.id FROM public.cylinder_types ct
      WHERE LOWER(COALESCE(cm.notes, '')) LIKE '%' || LOWER(ct.name) || '%'
         OR LOWER(COALESCE(cm.notes, '')) LIKE '%' || ROUND(ct.weight_kg)::text || 'kg%'
         OR LOWER(COALESCE(cm.notes, '')) LIKE '%' || ROUND(ct.weight_kg)::text || ' kg%'
      ORDER BY ct.weight_kg DESC
      LIMIT 1
    )
  ) IS NOT NULL
ON CONFLICT (idempotency_key) DO NOTHING;

ALTER TABLE public.supplier_purchases
  ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS additional_charges numeric(12,2) NOT NULL DEFAULT 0 CHECK (additional_charges >= 0),
  ADD COLUMN IF NOT EXISTS deposit_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_total >= 0),
  ADD COLUMN IF NOT EXISTS empty_returned_qty integer NOT NULL DEFAULT 0 CHECK (empty_returned_qty >= 0),
  ADD COLUMN IF NOT EXISTS empty_unreturned_qty integer NOT NULL DEFAULT 0 CHECK (empty_unreturned_qty >= 0),
  ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('paid', 'partial', 'pending')),
  ADD COLUMN IF NOT EXISTS idempotency_key text UNIQUE;

UPDATE public.supplier_purchases
SET payment_status = CASE
  WHEN outstanding_amount <= 0 AND total_amount > 0 THEN 'paid'
  WHEN amount_paid > 0 AND outstanding_amount > 0 THEN 'partial'
  ELSE 'pending'
END
WHERE payment_status = 'pending' AND (amount_paid > 0 OR outstanding_amount <= 0);

ALTER TABLE public.supplier_purchase_items
  ADD COLUMN IF NOT EXISTS empty_returned_qty integer NOT NULL DEFAULT 0 CHECK (empty_returned_qty >= 0),
  ADD COLUMN IF NOT EXISTS empty_unreturned_qty integer NOT NULL DEFAULT 0 CHECK (empty_unreturned_qty >= 0),
  ADD COLUMN IF NOT EXISTS deposit_per_cylinder numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_per_cylinder >= 0),
  ADD COLUMN IF NOT EXISTS deposit_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0);

-- Supplier Cylinder Deposits & Settlement History (Phase 4)
CREATE TABLE IF NOT EXISTS public.supplier_cylinder_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_purchase_id uuid REFERENCES public.supplier_purchases(id) ON DELETE CASCADE,
  supplier_company_id uuid REFERENCES public.supplier_companies(id) ON DELETE SET NULL,
  supplier_name text NOT NULL,
  cylinder_type_id uuid NOT NULL REFERENCES public.cylinder_types(id) ON DELETE RESTRICT,
  initial_unreturned_qty integer NOT NULL CHECK (initial_unreturned_qty > 0),
  pending_return_qty integer NOT NULL CHECK (pending_return_qty >= 0),
  deposit_per_cylinder numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_per_cylinder >= 0),
  deposit_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_paid >= 0),
  deposit_refunded numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_refunded >= 0),
  deposit_adjusted numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_adjusted >= 0),
  outstanding_deposit numeric(12,2) GENERATED ALWAYS AS (GREATEST(0, deposit_paid - deposit_refunded - deposit_adjusted)) STORED,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_settled', 'settled', 'voided')),
  deposit_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_deposits_company ON public.supplier_cylinder_deposits(supplier_company_id, status);
CREATE INDEX IF NOT EXISTS idx_supplier_deposits_type ON public.supplier_cylinder_deposits(cylinder_type_id);

ALTER TABLE public.supplier_cylinder_deposits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin access supplier_cylinder_deposits" ON public.supplier_cylinder_deposits;
CREATE POLICY "Admin access supplier_cylinder_deposits"
  ON public.supplier_cylinder_deposits FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE TABLE IF NOT EXISTS public.supplier_deposit_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_deposit_id uuid NOT NULL REFERENCES public.supplier_cylinder_deposits(id) ON DELETE CASCADE,
  settlement_type text NOT NULL CHECK (settlement_type IN ('cash_refund', 'bank_refund', 'adjusted_against_purchase', 'empty_returned_only')),
  cylinders_returned_qty integer NOT NULL DEFAULT 0 CHECK (cylinders_returned_qty >= 0),
  settlement_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (settlement_amount >= 0),
  settlement_date date NOT NULL DEFAULT CURRENT_DATE,
  reference_purchase_id uuid REFERENCES public.supplier_purchases(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_deposit_settlements_dep ON public.supplier_deposit_settlements(supplier_deposit_id);

ALTER TABLE public.supplier_deposit_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin access supplier_deposit_settlements" ON public.supplier_deposit_settlements;
CREATE POLICY "Admin access supplier_deposit_settlements"
  ON public.supplier_deposit_settlements FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ==============================================================================
-- 3. PERSONAL & BUSINESS EXPENSES MODULE (PHASE 6)
-- ==============================================================================

CREATE SEQUENCE IF NOT EXISTS public.expense_code_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_expense_code()
RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN 'EXP-' || lpad(nextval('public.expense_code_seq')::text, 6, '0');
END;
$$;

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_code text UNIQUE NOT NULL DEFAULT public.generate_expense_code(),
  title text NOT NULL,
  category text NOT NULL,
  classification text NOT NULL CHECK (classification IN ('business', 'personal')),
  is_loan_principal boolean NOT NULL DEFAULT false,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  amount_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  payment_date date,
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'card', 'other')),
  payment_status text NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'pending')),
  recurrence_type text NOT NULL DEFAULT 'one_time' CHECK (recurrence_type IN ('one_time', 'monthly', 'quarterly', 'yearly')),
  recurrence_parent_id uuid REFERENCES public.expenses(id) ON DELETE SET NULL,
  recurrence_period text,
  description text,
  receipt_storage_path text,
  is_cancelled boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_unique_recurrence_period
  ON public.expenses(COALESCE(recurrence_parent_id, id), recurrence_period)
  WHERE recurrence_period IS NOT NULL AND is_cancelled = false;

CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_classification ON public.expenses(classification, category, payment_status);
CREATE INDEX IF NOT EXISTS idx_expenses_due_date ON public.expenses(due_date) WHERE payment_status <> 'paid' AND is_cancelled = false;

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin access expenses" ON public.expenses;
CREATE POLICY "Admin access expenses"
  ON public.expenses FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE TABLE IF NOT EXISTS public.expense_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'card', 'other')),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_payments_expense_id ON public.expense_payments(expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_payments_date ON public.expense_payments(payment_date DESC);

ALTER TABLE public.expense_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin access expense_payments" ON public.expense_payments;
CREATE POLICY "Admin access expense_payments"
  ON public.expense_payments FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ==============================================================================
-- 4. INVENTORY RPCS (MONTHLY CARRY-FORWARD, RETURNS, ADJUSTMENTS)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_monthly_inventory_report(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_start date;
  v_end date;
  v_rows jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  v_start := COALESCE(p_start_date, date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)::date);
  v_end := COALESCE(p_end_date, (date_trunc('month', v_start) + interval '1 month - 1 day')::date);

  IF v_end < v_start THEN
    RAISE EXCEPTION 'End date cannot be earlier than start date.';
  END IF;

  WITH base AS (
    SELECT
      ct.id AS cylinder_type_id,
      ct.name,
      ct.weight_kg,
      ct.default_price,
      COALESCE(iob.opening_full_quantity, 0) AS base_full,
      COALESCE(iob.opening_empty_quantity, 0) AS base_empty,
      COALESCE(iob.opening_damaged_quantity, 0) AS base_damaged,
      COALESCE(iob.opening_customer_held_quantity, 0) AS base_customer_held
    FROM public.cylinder_types ct
    LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
    WHERE ct.is_active = true
  ),
  prior_mov AS (
    SELECT
      il.cylinder_type_id,
      COALESCE(SUM(il.full_qty_delta), 0)::int AS prior_full,
      COALESCE(SUM(il.empty_qty_delta), 0)::int AS prior_empty,
      COALESCE(SUM(il.damaged_qty_delta), 0)::int AS prior_damaged,
      COALESCE(SUM(il.customer_held_delta), 0)::int AS prior_customer_held
    FROM public.inventory_ledger il
    WHERE il.transaction_date < v_start
    GROUP BY il.cylinder_type_id
  ),
  period_mov AS (
    SELECT
      il.cylinder_type_id,
      COALESCE(SUM(CASE WHEN il.source_module = 'supplier_purchase' THEN il.full_qty_delta ELSE 0 END), 0)::int AS full_received,
      COALESCE(SUM(CASE WHEN il.source_module IN ('customer_sale', 'reversal') AND il.movement_type IN ('customer_sale_out', 'customer_sale_reversal') THEN -il.full_qty_delta ELSE 0 END), 0)::int AS full_sold,
      COALESCE(SUM(CASE WHEN il.source_module = 'customer_return' AND il.empty_qty_delta > 0 THEN il.empty_qty_delta ELSE 0 END), 0)::int AS empty_from_customers,
      COALESCE(SUM(CASE WHEN il.source_module IN ('supplier_purchase', 'supplier_return') AND il.empty_qty_delta < 0 THEN -il.empty_qty_delta ELSE 0 END), 0)::int AS empty_to_suppliers,
      COALESCE(SUM(il.damaged_qty_delta), 0)::int AS damaged_delta,
      COALESCE(SUM(CASE WHEN il.source_module = 'adjustment' THEN il.full_qty_delta ELSE 0 END), 0)::int AS adjustment_full_delta,
      COALESCE(SUM(CASE WHEN il.source_module = 'adjustment' THEN il.empty_qty_delta ELSE 0 END), 0)::int AS adjustment_empty_delta,
      COALESCE(SUM(il.full_qty_delta), 0)::int AS net_full_delta,
      COALESCE(SUM(il.empty_qty_delta), 0)::int AS net_empty_delta,
      COALESCE(SUM(il.damaged_qty_delta), 0)::int AS net_damaged_delta,
      COALESCE(SUM(il.customer_held_delta), 0)::int AS net_customer_held_delta
    FROM public.inventory_ledger il
    WHERE il.transaction_date BETWEEN v_start AND v_end
    GROUP BY il.cylinder_type_id
  ),
  pending_sup AS (
    SELECT
      scd.cylinder_type_id,
      COALESCE(SUM(scd.pending_return_qty), 0)::int AS pending_supplier_returns
    FROM public.supplier_cylinder_deposits scd
    WHERE scd.status IN ('open', 'partially_settled')
    GROUP BY scd.cylinder_type_id
  ),
  in_del AS (
    SELECT
      di.cylinder_type_id,
      COALESCE(SUM(di.quantity), 0)::int AS in_delivery_qty
    FROM public.delivery_items di
    JOIN public.deliveries d ON d.id = di.delivery_id
    WHERE d.status IN ('pending', 'assigned', 'out_for_delivery')
      AND d.delivery_date <= v_end
    GROUP BY di.cylinder_type_id
  ),
  computed AS (
    SELECT
      b.cylinder_type_id,
      b.name,
      b.weight_kg,
      b.default_price,
      (b.base_full + COALESCE(pm.prior_full, 0)) AS opening_full,
      (b.base_empty + COALESCE(pm.prior_empty, 0)) AS opening_empty,
      (b.base_damaged + COALESCE(pm.prior_damaged, 0)) AS opening_damaged,
      (b.base_customer_held + COALESCE(pm.prior_customer_held, 0)) AS opening_customer_held,
      COALESCE(cur.full_received, 0) AS full_received,
      COALESCE(cur.full_sold, 0) AS full_sold,
      COALESCE(cur.empty_from_customers, 0) AS empty_from_customers,
      COALESCE(cur.empty_to_suppliers, 0) AS empty_to_suppliers,
      COALESCE(cur.damaged_delta, 0) AS damaged_delta,
      COALESCE(cur.adjustment_full_delta, 0) AS adjustment_full_delta,
      COALESCE(cur.adjustment_empty_delta, 0) AS adjustment_empty_delta,
      (b.base_full + COALESCE(pm.prior_full, 0) + COALESCE(cur.net_full_delta, 0)) AS closing_full,
      (b.base_empty + COALESCE(pm.prior_empty, 0) + COALESCE(cur.net_empty_delta, 0)) AS closing_empty,
      (b.base_damaged + COALESCE(pm.prior_damaged, 0) + COALESCE(cur.net_damaged_delta, 0)) AS closing_damaged,
      GREATEST(0, (b.base_customer_held + COALESCE(pm.prior_customer_held, 0) + COALESCE(cur.net_customer_held_delta, 0))) AS closing_customer_held,
      COALESCE(ps.pending_supplier_returns, 0) AS pending_supplier_returns,
      COALESCE(idel.in_delivery_qty, 0) AS in_delivery_qty
    FROM base b
    LEFT JOIN prior_mov pm ON pm.cylinder_type_id = b.cylinder_type_id
    LEFT JOIN period_mov cur ON cur.cylinder_type_id = b.cylinder_type_id
    LEFT JOIN pending_sup ps ON ps.cylinder_type_id = b.cylinder_type_id
    LEFT JOIN in_del idel ON idel.cylinder_type_id = b.cylinder_type_id
    ORDER BY b.weight_kg ASC
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(computed.*)), '[]'::jsonb)
  INTO v_rows
  FROM computed;

  RETURN jsonb_build_object(
    'start_date', v_start,
    'end_date', v_end,
    'items', v_rows
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_monthly_inventory_report(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_monthly_inventory_report(date, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_cylinder_return_v2(
  p_customer_id uuid,
  p_cylinder_type_id uuid,
  p_quantity integer,
  p_condition text DEFAULT 'empty',
  p_return_date date DEFAULT CURRENT_DATE,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_type_name text;
  v_mov_id uuid;
  v_ledger_id uuid;
  v_is_damaged boolean;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Return quantity must be greater than zero.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.inventory_ledger WHERE idempotency_key = p_idempotency_key
  ) THEN
    SELECT id INTO v_ledger_id FROM public.inventory_ledger WHERE idempotency_key = p_idempotency_key;
    RETURN jsonb_build_object('success', true, 'deduplicated', true, 'ledger_id', v_ledger_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Customer not found.';
  END IF;

  SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = p_cylinder_type_id;
  IF v_type_name IS NULL THEN
    RAISE EXCEPTION 'Invalid cylinder type.';
  END IF;

  v_is_damaged := LOWER(COALESCE(p_condition, 'empty')) = 'damaged';

  INSERT INTO public.cylinder_movements (
    customer_id, cylinder_type_id, quantity, movement_type, movement_date, notes, created_by
  ) VALUES (
    p_customer_id,
    p_cylinder_type_id,
    p_quantity,
    'returned',
    p_return_date::timestamptz,
    CONCAT_WS(' | ', 'Returned ' || p_quantity || ' cylinders (' || v_type_name || ', ' || COALESCE(p_condition, 'empty') || ')', NULLIF(TRIM(p_notes), '')),
    v_actor_id
  )
  RETURNING id INTO v_mov_id;

  INSERT INTO public.inventory_ledger (
    transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
    transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
    idempotency_key, notes, created_by
  ) VALUES (
    'RET-' || LEFT(v_mov_id::text, 8),
    p_cylinder_type_id,
    'customer_return',
    v_mov_id,
    CASE WHEN v_is_damaged THEN 'customer_damaged_return' ELSE 'customer_empty_return' END,
    p_return_date,
    0,
    CASE WHEN v_is_damaged THEN 0 ELSE p_quantity END,
    CASE WHEN v_is_damaged THEN p_quantity ELSE 0 END,
    -p_quantity,
    p_idempotency_key,
    COALESCE(NULLIF(TRIM(p_notes), ''), 'Customer cylinder return (' || v_type_name || ')'),
    v_actor_id
  )
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id,
    'CYLINDER_RETURN_RECORDED',
    'cylinder_movements',
    v_mov_id,
    jsonb_build_object(
      'customer_id', p_customer_id,
      'cylinder_type_id', p_cylinder_type_id,
      'cylinder_type_name', v_type_name,
      'quantity', p_quantity,
      'condition', COALESCE(p_condition, 'empty'),
      'return_date', p_return_date
    )
  );

  RETURN jsonb_build_object('success', true, 'movement_id', v_mov_id, 'ledger_id', v_ledger_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_cylinder_return_v2(uuid, uuid, integer, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_cylinder_return_v2(uuid, uuid, integer, text, date, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_inventory_adjustment_v2(
  p_cylinder_type_id uuid,
  p_stock_bucket text, -- 'full' | 'empty' | 'damaged'
  p_quantity_delta integer,
  p_adjustment_date date DEFAULT CURRENT_DATE,
  p_reason text DEFAULT NULL,
  p_allow_negative boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_type_name text;
  v_current_full integer := 0;
  v_current_empty integer := 0;
  v_current_damaged integer := 0;
  v_ledger_id uuid;
  v_full_delta integer := 0;
  v_empty_delta integer := 0;
  v_damaged_delta integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment quantity delta must be non-zero.';
  END IF;

  IF TRIM(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Adjustment reason is required for audit compliance.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.inventory_ledger WHERE idempotency_key = p_idempotency_key
  ) THEN
    SELECT id INTO v_ledger_id FROM public.inventory_ledger WHERE idempotency_key = p_idempotency_key;
    RETURN jsonb_build_object('success', true, 'deduplicated', true, 'ledger_id', v_ledger_id);
  END IF;

  SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = p_cylinder_type_id;
  IF v_type_name IS NULL THEN
    RAISE EXCEPTION 'Cylinder type not found.';
  END IF;

  SELECT
    COALESCE(iob.opening_full_quantity, 0) + COALESCE(SUM(il.full_qty_delta), 0),
    COALESCE(iob.opening_empty_quantity, 0) + COALESCE(SUM(il.empty_qty_delta), 0),
    COALESCE(iob.opening_damaged_quantity, 0) + COALESCE(SUM(il.damaged_qty_delta), 0)
  INTO v_current_full, v_current_empty, v_current_damaged
  FROM public.cylinder_types ct
  LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
  LEFT JOIN public.inventory_ledger il ON il.cylinder_type_id = ct.id
  WHERE ct.id = p_cylinder_type_id
  GROUP BY iob.opening_full_quantity, iob.opening_empty_quantity, iob.opening_damaged_quantity;

  IF p_stock_bucket = 'full' THEN
    v_full_delta := p_quantity_delta;
    IF NOT p_allow_negative AND (v_current_full + v_full_delta) < 0 THEN
      RAISE EXCEPTION 'Insufficient full % stock (% available, cannot adjust by %).', v_type_name, v_current_full, p_quantity_delta;
    END IF;
  ELSIF p_stock_bucket = 'empty' THEN
    v_empty_delta := p_quantity_delta;
    IF NOT p_allow_negative AND (v_current_empty + v_empty_delta) < 0 THEN
      RAISE EXCEPTION 'Insufficient empty % stock (% available, cannot adjust by %).', v_type_name, v_current_empty, p_quantity_delta;
    END IF;
  ELSIF p_stock_bucket = 'damaged' THEN
    v_damaged_delta := p_quantity_delta;
    IF NOT p_allow_negative AND (v_current_damaged + v_damaged_delta) < 0 THEN
      RAISE EXCEPTION 'Insufficient damaged % stock (% available, cannot adjust by %).', v_type_name, v_current_damaged, p_quantity_delta;
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid stock bucket %. Expected full, empty, or damaged.', p_stock_bucket;
  END IF;

  INSERT INTO public.inventory_ledger (
    transaction_ref, cylinder_type_id, source_module, movement_type,
    transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta,
    idempotency_key, notes, created_by
  ) VALUES (
    'ADJ-' || to_char(now(), 'YYYYMMDDHH24MISS'),
    p_cylinder_type_id,
    'adjustment',
    CASE
      WHEN p_stock_bucket = 'damaged' AND p_quantity_delta > 0 THEN 'damaged_mark'
      WHEN p_stock_bucket = 'damaged' AND p_quantity_delta < 0 THEN 'damaged_repair'
      WHEN p_quantity_delta > 0 THEN 'adjustment_in'
      ELSE 'adjustment_out'
    END,
    p_adjustment_date,
    v_full_delta,
    v_empty_delta,
    v_damaged_delta,
    p_idempotency_key,
    TRIM(p_reason),
    v_actor_id
  )
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id,
    'INVENTORY_ADJUSTMENT_RECORDED',
    'inventory_ledger',
    v_ledger_id,
    jsonb_build_object(
      'cylinder_type_id', p_cylinder_type_id,
      'cylinder_type_name', v_type_name,
      'bucket', p_stock_bucket,
      'delta', p_quantity_delta,
      'reason', TRIM(p_reason),
      'allow_negative_override', p_allow_negative
    )
  );

  RETURN jsonb_build_object('success', true, 'ledger_id', v_ledger_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_inventory_adjustment_v2(uuid, text, integer, date, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_inventory_adjustment_v2(uuid, text, integer, date, text, boolean, text) TO authenticated, service_role;

-- ==============================================================================
-- 5. SUPPLIER PURCHASES V2 & DEPOSIT SETTLEMENT RPCS (PHASE 4)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_supplier_purchase_v2(
  p_supplier_name text,
  p_supplier_company_id uuid DEFAULT NULL,
  p_purchase_source text DEFAULT 'manual',
  p_invoice_number text DEFAULT '',
  p_invoice_date date DEFAULT CURRENT_DATE,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_tax_amount numeric DEFAULT 0,
  p_additional_charges numeric DEFAULT 0,
  p_discount_amount numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0,
  p_payment_method text DEFAULT 'bank_transfer',
  p_notes text DEFAULT NULL,
  p_bill_storage_path text DEFAULT NULL,
  p_extraction_info jsonb DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_clean_supplier text;
  v_clean_invoice text;
  v_purchase_id uuid;
  v_purchase_code text;
  v_item jsonb;
  v_type_id uuid;
  v_type_name text;
  v_full_qty integer;
  v_unit_price numeric(12,2);
  v_item_tax numeric(12,2);
  v_empty_ret integer;
  v_empty_unret integer;
  v_dep_per_cyl numeric(12,2);
  v_item_dep_total numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_deposit_total numeric(12,2) := 0;
  v_total_empty_ret integer := 0;
  v_total_empty_unret integer := 0;
  v_total_amount numeric(12,2) := 0;
  v_paid numeric(12,2) := 0;
  v_outstanding numeric(12,2) := 0;
  v_payment_status text;
  v_available_empty integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, purchase_code INTO v_purchase_id, v_purchase_code
    FROM public.supplier_purchases WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'deduplicated', true, 'id', v_purchase_id, 'purchase_code', v_purchase_code);
    END IF;
  END IF;

  v_clean_supplier := TRIM(COALESCE(p_supplier_name, ''));
  v_clean_invoice := TRIM(COALESCE(p_invoice_number, ''));
  IF v_clean_supplier = '' THEN
    RAISE EXCEPTION 'Supplier name is required.';
  END IF;
  IF v_clean_invoice = '' THEN
    RAISE EXCEPTION 'Supplier invoice number is required.';
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one cylinder line item is required.';
  END IF;
  IF COALESCE(p_tax_amount, 0) < 0 OR COALESCE(p_additional_charges, 0) < 0 OR COALESCE(p_discount_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Tax, additional charges, and discount cannot be negative.';
  END IF;

  -- Validate items and compute authoritative server-side totals
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_type_id := (v_item->>'cylinder_type_id')::uuid;
    v_full_qty := COALESCE((v_item->>'quantity')::integer, 0);
    v_unit_price := COALESCE((v_item->>'unit_price')::numeric, 0);
    v_item_tax := COALESCE((v_item->>'tax_amount')::numeric, 0);
    v_empty_ret := COALESCE((v_item->>'empty_returned_qty')::integer, 0);
    v_dep_per_cyl := COALESCE((v_item->>'deposit_per_cylinder')::numeric, 0);

    IF v_full_qty <= 0 THEN
      RAISE EXCEPTION 'Purchased cylinder quantity must be greater than zero.';
    END IF;
    IF v_unit_price < 0 OR v_item_tax < 0 OR v_dep_per_cyl < 0 THEN
      RAISE EXCEPTION 'Prices, taxes, and deposits cannot be negative.';
    END IF;
    IF v_empty_ret < 0 OR v_empty_ret > v_full_qty THEN
      RAISE EXCEPTION 'Empty cylinders returned (%) cannot exceed purchased full cylinders (%).', v_empty_ret, v_full_qty;
    END IF;

    SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = v_type_id;
    IF v_type_name IS NULL THEN
      RAISE EXCEPTION 'Invalid cylinder type ID %.', v_type_id;
    END IF;

    IF v_empty_ret > 0 THEN
      PERFORM pg_advisory_xact_lock(hashtext(v_type_id::text));
      SELECT COALESCE(iob.opening_empty_quantity, 0) + COALESCE(SUM(il.empty_qty_delta), 0)
      INTO v_available_empty
      FROM public.cylinder_types ct
      LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
      LEFT JOIN public.inventory_ledger il ON il.cylinder_type_id = ct.id
      WHERE ct.id = v_type_id
      GROUP BY iob.opening_empty_quantity;

      IF COALESCE(v_available_empty, 0) < v_empty_ret THEN
        RAISE EXCEPTION 'Insufficient empty % cylinders in warehouse (% available, % requested for return).', v_type_name, COALESCE(v_available_empty, 0), v_empty_ret;
      END IF;
    END IF;

    v_empty_unret := GREATEST(0, COALESCE((v_item->>'empty_unreturned_qty')::integer, v_full_qty - v_empty_ret));
    IF (v_empty_ret + v_empty_unret) > v_full_qty THEN
      RAISE EXCEPTION 'Empty returned + unreturned cannot exceed purchased quantity for %.', v_type_name;
    END IF;

    v_item_dep_total := ROUND(v_empty_unret * v_dep_per_cyl, 2);
    v_subtotal := v_subtotal + ROUND(v_full_qty * v_unit_price, 2);
    v_deposit_total := v_deposit_total + v_item_dep_total;
    v_total_empty_ret := v_total_empty_ret + v_empty_ret;
    v_total_empty_unret := v_total_empty_unret + v_empty_unret;
  END LOOP;

  v_total_amount := GREATEST(0, ROUND(v_subtotal + COALESCE(p_tax_amount, 0) + COALESCE(p_additional_charges, 0) - COALESCE(p_discount_amount, 0) + v_deposit_total, 2));
  v_paid := GREATEST(0, ROUND(COALESCE(p_amount_paid, 0), 2));
  IF v_paid > v_total_amount THEN
    RAISE EXCEPTION 'Amount paid (₹%) cannot exceed total invoice amount (₹%).', v_paid, v_total_amount;
  END IF;

  v_outstanding := GREATEST(0, v_total_amount - v_paid);
  v_payment_status := CASE
    WHEN v_outstanding = 0 THEN 'paid'
    WHEN v_paid > 0 THEN 'partial'
    ELSE 'pending'
  END;

  v_purchase_code := public.generate_supplier_purchase_code();

  INSERT INTO public.supplier_purchases (
    purchase_code, supplier_name, supplier_company_id, purchase_source,
    invoice_number, invoice_date, subtotal, tax_amount, additional_charges,
    discount_amount, deposit_total, empty_returned_qty, empty_unreturned_qty,
    total_amount, amount_paid, outstanding_amount, payment_method, payment_status,
    status, bill_storage_path, notes, idempotency_key, created_by
  ) VALUES (
    v_purchase_code, v_clean_supplier, p_supplier_company_id,
    COALESCE(NULLIF(p_purchase_source, ''), CASE WHEN p_bill_storage_path IS NOT NULL THEN 'ocr_upload' ELSE 'manual' END),
    v_clean_invoice, p_invoice_date, v_subtotal, ROUND(COALESCE(p_tax_amount, 0), 2),
    ROUND(COALESCE(p_additional_charges, 0), 2), ROUND(COALESCE(p_discount_amount, 0), 2),
    v_deposit_total, v_total_empty_ret, v_total_empty_unret,
    v_total_amount, v_paid, v_outstanding,
    COALESCE(NULLIF(p_payment_method, ''), 'bank_transfer'), v_payment_status,
    'confirmed', p_bill_storage_path, p_notes, p_idempotency_key, v_actor_id
  )
  RETURNING id INTO v_purchase_id;

  -- Insert line items, deposit obligations, and inventory ledger movements atomically
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_type_id := (v_item->>'cylinder_type_id')::uuid;
    v_full_qty := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_item_tax := COALESCE((v_item->>'tax_amount')::numeric, 0);
    v_empty_ret := COALESCE((v_item->>'empty_returned_qty')::integer, 0);
    v_empty_unret := GREATEST(0, COALESCE((v_item->>'empty_unreturned_qty')::integer, v_full_qty - v_empty_ret));
    v_dep_per_cyl := COALESCE((v_item->>'deposit_per_cylinder')::numeric, 0);
    v_item_dep_total := ROUND(v_empty_unret * v_dep_per_cyl, 2);

    INSERT INTO public.supplier_purchase_items (
      supplier_purchase_id, cylinder_type_id, quantity, unit_price, tax_amount, total_price,
      empty_returned_qty, empty_unreturned_qty, deposit_per_cylinder, deposit_amount
    ) VALUES (
      v_purchase_id, v_type_id, v_full_qty, v_unit_price, v_item_tax,
      ROUND(v_full_qty * v_unit_price, 2),
      v_empty_ret, v_empty_unret, v_dep_per_cyl, v_item_dep_total
    );

    -- Full cylinders received into warehouse
    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, full_qty_delta, unit_cost, idempotency_key, notes, created_by
    ) VALUES (
      v_purchase_code, v_type_id, 'supplier_purchase', v_purchase_id, 'supplier_purchase_in',
      p_invoice_date, v_full_qty, v_unit_price,
      'SPUR_IN_' || v_purchase_id::text || '_' || v_type_id::text,
      'Supplier purchase ' || v_purchase_code || ' (' || v_clean_supplier || ')',
      v_actor_id
    );

    -- Empty cylinders returned to supplier immediately
    IF v_empty_ret > 0 THEN
      INSERT INTO public.inventory_ledger (
        transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
        transaction_date, empty_qty_delta, idempotency_key, notes, created_by
      ) VALUES (
        v_purchase_code, v_type_id, 'supplier_return', v_purchase_id, 'supplier_empty_return',
        p_invoice_date, -v_empty_ret,
        'SPUR_RET_' || v_purchase_id::text || '_' || v_type_id::text,
        'Empty cylinders returned with purchase ' || v_purchase_code,
        v_actor_id
      );
    END IF;

    -- Refundable deposit / pending empty return tracking
    IF v_empty_unret > 0 THEN
      INSERT INTO public.supplier_cylinder_deposits (
        supplier_purchase_id, supplier_company_id, supplier_name, cylinder_type_id,
        initial_unreturned_qty, pending_return_qty, deposit_per_cylinder, deposit_paid,
        status, deposit_date, notes, created_by
      ) VALUES (
        v_purchase_id, p_supplier_company_id, v_clean_supplier, v_type_id,
        v_empty_unret, v_empty_unret, v_dep_per_cyl, v_item_dep_total,
        'open', p_invoice_date, 'Pending empty return from ' || v_purchase_code, v_actor_id
      );
    END IF;
  END LOOP;

  IF v_paid > 0 THEN
    INSERT INTO public.supplier_payments (
      supplier_purchase_id, amount, payment_method, payment_date, notes, created_by
    ) VALUES (
      v_purchase_id, v_paid, COALESCE(NULLIF(p_payment_method, ''), 'bank_transfer'),
      p_invoice_date, 'Initial payment on purchase confirmation', v_actor_id
    );
  END IF;

  IF p_extraction_info IS NOT NULL THEN
    INSERT INTO public.bill_extractions (
      supplier_purchase_id, extraction_status, raw_extracted_data, reviewed_data, reviewed_by, reviewed_at
    ) VALUES (
      v_purchase_id, 'completed', p_extraction_info,
      jsonb_build_object('supplier_name', v_clean_supplier, 'invoice_number', v_clean_invoice, 'total_amount', v_total_amount),
      v_actor_id, now()
    );
  END IF;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id,
    'supplier_purchase_confirmed',
    'supplier_purchases',
    v_purchase_id,
    jsonb_build_object(
      'purchase_code', v_purchase_code,
      'supplier_name', v_clean_supplier,
      'invoice_number', v_clean_invoice,
      'total_amount', v_total_amount,
      'deposit_total', v_deposit_total,
      'empty_returned_qty', v_total_empty_ret,
      'empty_unreturned_qty', v_total_empty_unret
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'id', v_purchase_id,
    'purchase_code', v_purchase_code,
    'total_amount', v_total_amount,
    'deposit_total', v_deposit_total,
    'outstanding_amount', v_outstanding
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_supplier_purchase_v2(text, uuid, text, text, date, jsonb, numeric, numeric, numeric, numeric, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_supplier_purchase_v2(text, uuid, text, text, date, jsonb, numeric, numeric, numeric, numeric, text, text, text, jsonb, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_supplier_empty_return_v2(
  p_supplier_deposit_id uuid,
  p_return_qty integer,
  p_settlement_type text DEFAULT 'cash_refund', -- 'cash_refund' | 'bank_refund' | 'adjusted_against_purchase' | 'empty_returned_only'
  p_settlement_amount numeric DEFAULT 0,
  p_settlement_date date DEFAULT CURRENT_DATE,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_dep record;
  v_available_empty integer := 0;
  v_new_pending integer;
  v_outstanding_dep numeric(12,2);
  v_refund_add numeric(12,2) := 0;
  v_adj_add numeric(12,2) := 0;
  v_new_status text;
  v_settlement_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  SELECT * INTO v_dep FROM public.supplier_cylinder_deposits WHERE id = p_supplier_deposit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier deposit record not found.';
  END IF;
  IF v_dep.status IN ('settled', 'voided') THEN
    RAISE EXCEPTION 'This supplier deposit obligation is already %.', v_dep.status;
  END IF;
  IF p_return_qty IS NULL OR p_return_qty < 0 OR p_return_qty > v_dep.pending_return_qty THEN
    RAISE EXCEPTION 'Return quantity (%) must be between 0 and pending return quantity (%).', p_return_qty, v_dep.pending_return_qty;
  END IF;
  IF COALESCE(p_settlement_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Settlement amount cannot be negative.';
  END IF;

  v_outstanding_dep := GREATEST(0, v_dep.deposit_paid - v_dep.deposit_refunded - v_dep.deposit_adjusted);
  IF COALESCE(p_settlement_amount, 0) > v_outstanding_dep THEN
    RAISE EXCEPTION 'Settlement amount (₹%) cannot exceed outstanding refundable deposit (₹%).', p_settlement_amount, v_outstanding_dep;
  END IF;

  IF p_return_qty > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext(v_dep.cylinder_type_id::text));
    SELECT COALESCE(iob.opening_empty_quantity, 0) + COALESCE(SUM(il.empty_qty_delta), 0)
    INTO v_available_empty
    FROM public.cylinder_types ct
    LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
    LEFT JOIN public.inventory_ledger il ON il.cylinder_type_id = ct.id
    WHERE ct.id = v_dep.cylinder_type_id
    GROUP BY iob.opening_empty_quantity;

    IF COALESCE(v_available_empty, 0) < p_return_qty THEN
      RAISE EXCEPTION 'Insufficient empty cylinders in warehouse (% available, % requested).', COALESCE(v_available_empty, 0), p_return_qty;
    END IF;
  END IF;

  IF p_settlement_type IN ('cash_refund', 'bank_refund') THEN
    v_refund_add := ROUND(COALESCE(p_settlement_amount, 0), 2);
  ELSIF p_settlement_type = 'adjusted_against_purchase' THEN
    v_adj_add := ROUND(COALESCE(p_settlement_amount, 0), 2);
  END IF;

  v_new_pending := v_dep.pending_return_qty - COALESCE(p_return_qty, 0);
  v_new_status := CASE
    WHEN v_new_pending = 0 AND (v_outstanding_dep - v_refund_add - v_adj_add) <= 0 THEN 'settled'
    ELSE 'partially_settled'
  END;

  UPDATE public.supplier_cylinder_deposits
  SET
    pending_return_qty = v_new_pending,
    deposit_refunded = deposit_refunded + v_refund_add,
    deposit_adjusted = deposit_adjusted + v_adj_add,
    status = v_new_status,
    updated_at = now()
  WHERE id = p_supplier_deposit_id;

  INSERT INTO public.supplier_deposit_settlements (
    supplier_deposit_id, settlement_type, cylinders_returned_qty, settlement_amount, settlement_date, notes, created_by
  ) VALUES (
    p_supplier_deposit_id, p_settlement_type, COALESCE(p_return_qty, 0),
    ROUND(COALESCE(p_settlement_amount, 0), 2), p_settlement_date, p_notes, v_actor_id
  )
  RETURNING id INTO v_settlement_id;

  IF p_return_qty > 0 THEN
    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, empty_qty_delta, idempotency_key, notes, created_by
    ) VALUES (
      'SRET-' || LEFT(v_settlement_id::text, 8),
      v_dep.cylinder_type_id,
      'supplier_return',
      v_settlement_id,
      'supplier_empty_return',
      p_settlement_date,
      -p_return_qty,
      COALESCE(p_idempotency_key, 'SRET_' || v_settlement_id::text),
      'Empty return settlement to ' || v_dep.supplier_name,
      v_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id,
    'SUPPLIER_DEPOSIT_SETTLED',
    'supplier_cylinder_deposits',
    p_supplier_deposit_id,
    jsonb_build_object(
      'returned_qty', p_return_qty,
      'settlement_type', p_settlement_type,
      'settlement_amount', p_settlement_amount,
      'remaining_pending', v_new_pending
    )
  );

  RETURN jsonb_build_object('success', true, 'settlement_id', v_settlement_id, 'status', v_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_supplier_empty_return_v2(uuid, integer, text, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_supplier_empty_return_v2(uuid, integer, text, numeric, date, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.add_supplier_payment_v2(
  p_supplier_purchase_id uuid,
  p_amount numeric,
  p_payment_method text DEFAULT 'bank_transfer',
  p_payment_date date DEFAULT CURRENT_DATE,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_pur record;
  v_new_paid numeric(12,2);
  v_new_outstanding numeric(12,2);
  v_pay_status text;
  v_payment_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_pur FROM public.supplier_purchases WHERE id = p_supplier_purchase_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier purchase not found.';
  END IF;
  IF v_pur.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment against a cancelled supplier purchase.';
  END IF;
  IF ROUND(p_amount, 2) > v_pur.outstanding_amount THEN
    RAISE EXCEPTION 'Payment amount (₹%) exceeds outstanding supplier balance (₹%).', ROUND(p_amount, 2), v_pur.outstanding_amount;
  END IF;

  INSERT INTO public.supplier_payments (
    supplier_purchase_id, amount, payment_method, payment_date, notes, created_by
  ) VALUES (
    p_supplier_purchase_id, ROUND(p_amount, 2), COALESCE(NULLIF(p_payment_method, ''), 'bank_transfer'),
    p_payment_date, p_notes, v_actor_id
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := ROUND(v_pur.amount_paid + p_amount, 2);
  v_new_outstanding := GREATEST(0, ROUND(v_pur.total_amount - v_new_paid, 2));
  v_pay_status := CASE
    WHEN v_new_outstanding = 0 THEN 'paid'
    WHEN v_new_paid > 0 THEN 'partial'
    ELSE 'pending'
  END;

  UPDATE public.supplier_purchases
  SET amount_paid = v_new_paid, outstanding_amount = v_new_outstanding, payment_status = v_pay_status, updated_at = now()
  WHERE id = p_supplier_purchase_id;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id, 'SUPPLIER_PAYMENT_RECORDED', 'supplier_payments', v_payment_id,
    jsonb_build_object('supplier_purchase_id', p_supplier_purchase_id, 'amount', ROUND(p_amount, 2), 'outstanding', v_new_outstanding)
  );

  RETURN jsonb_build_object('success', true, 'payment_id', v_payment_id, 'outstanding_amount', v_new_outstanding, 'payment_status', v_pay_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_supplier_payment_v2(uuid, numeric, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_supplier_payment_v2(uuid, numeric, text, date, text) TO authenticated, service_role;

-- Update cancel_supplier_purchase to reverse inventory ledger entries cleanly
CREATE OR REPLACE FUNCTION public.cancel_supplier_purchase(
  p_purchase_id uuid,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_pur RECORD;
  v_led RECORD;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_user_id := auth.uid();

  SELECT * INTO v_pur FROM public.supplier_purchases WHERE id = p_purchase_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier purchase not found.';
  END IF;
  IF v_pur.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', true, 'purchase_id', p_purchase_id, 'status', 'cancelled');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.supplier_cylinder_deposits
    WHERE supplier_purchase_id = p_purchase_id AND (deposit_refunded > 0 OR deposit_adjusted > 0)
  ) THEN
    RAISE EXCEPTION 'Cannot cancel purchase with already settled supplier deposits.';
  END IF;

  UPDATE public.supplier_purchases
  SET
    status = 'cancelled',
    notes = CONCAT_WS(' | ', notes, 'Cancelled: ' || COALESCE(p_reason, 'User requested cancellation')),
    updated_at = now()
  WHERE id = p_purchase_id;

  UPDATE public.supplier_cylinder_deposits
  SET status = 'voided', updated_at = now()
  WHERE supplier_purchase_id = p_purchase_id;

  -- Reverse all inventory_ledger entries linked to this supplier purchase
  FOR v_led IN
    SELECT * FROM public.inventory_ledger
    WHERE source_id = p_purchase_id
      AND source_module IN ('supplier_purchase', 'supplier_return')
      AND NOT EXISTS (SELECT 1 FROM public.inventory_ledger r WHERE r.reversal_of_id = public.inventory_ledger.id)
  LOOP
    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
      reversal_of_id, idempotency_key, notes, created_by
    ) VALUES (
      'REV-' || v_pur.purchase_code,
      v_led.cylinder_type_id,
      'reversal',
      p_purchase_id,
      'supplier_purchase_reversal',
      CURRENT_DATE,
      -v_led.full_qty_delta,
      -v_led.empty_qty_delta,
      -v_led.damaged_qty_delta,
      -v_led.customer_held_delta,
      v_led.id,
      'REV_' || v_led.id::text,
      'Reversal for cancelled supplier purchase ' || v_pur.purchase_code,
      v_user_id
    );
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_user_id, 'supplier_purchase_cancelled', 'supplier_purchases', p_purchase_id,
    jsonb_build_object('purchase_code', v_pur.purchase_code, 'reason', p_reason)
  );

  RETURN jsonb_build_object('success', true, 'purchase_id', p_purchase_id, 'status', 'cancelled');
END;
$function$;

-- ==============================================================================
-- 6. ATOMIC CUSTOMER SALES V2 (CREATE, UPDATE, CANCEL WITH INVENTORY REVERSAL)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_sale_transaction_v2(
  p_customer_id uuid,
  p_purchase_date date,
  p_items jsonb,
  p_discount_amount numeric DEFAULT 0,
  p_tax_amount numeric DEFAULT 0,
  p_deposit_amount numeric DEFAULT NULL,
  p_deposit_payment_method text DEFAULT 'cash',
  p_payment_amount numeric DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_delivery_status text DEFAULT 'delivered',
  p_notes text DEFAULT NULL,
  p_empty_return_quantity integer DEFAULT NULL,
  p_empty_return_type_id uuid DEFAULT NULL,
  p_allow_negative_stock boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_customer record;
  v_purchase_id uuid;
  v_purchase_code text;
  v_item jsonb;
  v_type_id uuid;
  v_type_name text;
  v_qty integer;
  v_unit_price numeric(12,2);
  v_gross_gas numeric(12,2) := 0;
  v_total_gas numeric(12,2) := 0;
  v_avail_full integer := 0;
  v_delivery_id uuid;
  v_address text;
  v_combined_notes text;
  v_ret_type_name text;
  v_mov_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, purchase_code INTO v_purchase_id, v_purchase_code
    FROM public.purchases WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'deduplicated', true, 'purchase_id', v_purchase_id, 'purchase_code', v_purchase_code);
    END IF;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found.';
  END IF;
  IF v_customer.is_active IS NOT TRUE OR v_customer.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Customer is inactive or archived. Cannot record sales for inactive customers.';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one sale item is required.';
  END IF;
  IF COALESCE(p_discount_amount, 0) < 0 OR COALESCE(p_tax_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Discount and tax cannot be negative.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_type_id := (v_item->>'cylinder_type_id')::uuid;
    v_qty := COALESCE((v_item->>'quantity')::integer, 0);
    v_unit_price := COALESCE((v_item->>'unit_price')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero.';
    END IF;
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Item unit price cannot be negative.';
    END IF;

    SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = v_type_id;
    IF v_type_name IS NULL THEN
      RAISE EXCEPTION 'Invalid cylinder type ID.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(v_type_id::text));
    IF NOT COALESCE(p_allow_negative_stock, false) THEN
      SELECT COALESCE(iob.opening_full_quantity, 0) + COALESCE(SUM(il.full_qty_delta), 0)
      INTO v_avail_full
      FROM public.cylinder_types ct
      LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
      LEFT JOIN public.inventory_ledger il ON il.cylinder_type_id = ct.id
      WHERE ct.id = v_type_id
      GROUP BY iob.opening_full_quantity;

      IF COALESCE(v_avail_full, 0) < v_qty THEN
        RAISE EXCEPTION 'Insufficient full % stock (% available, % requested).', v_type_name, COALESCE(v_avail_full, 0), v_qty;
      END IF;
    END IF;

    v_gross_gas := v_gross_gas + ROUND(v_qty * v_unit_price, 2);
  END LOOP;

  v_total_gas := GREATEST(0, ROUND(v_gross_gas + COALESCE(p_tax_amount, 0) - COALESCE(p_discount_amount, 0), 2));
  v_combined_notes := TRIM(COALESCE(p_notes, ''));

  IF COALESCE(p_empty_return_quantity, 0) > 0 AND p_empty_return_type_id IS NOT NULL THEN
    SELECT name INTO v_ret_type_name FROM public.cylinder_types WHERE id = p_empty_return_type_id;
    v_combined_notes := CONCAT_WS(' | ', NULLIF(v_combined_notes, ''), 'Empty - ' || p_empty_return_quantity || ' (' || COALESCE(v_ret_type_name, '') || ')');
  END IF;

  INSERT INTO public.purchases (
    customer_id, purchase_date, total_gas_amount, discount_amount, tax_amount,
    status, notes, idempotency_key, created_by
  ) VALUES (
    p_customer_id, p_purchase_date, v_total_gas,
    ROUND(COALESCE(p_discount_amount, 0), 2), ROUND(COALESCE(p_tax_amount, 0), 2),
    'completed', NULLIF(v_combined_notes, ''), p_idempotency_key, v_actor_id
  )
  RETURNING id, purchase_code INTO v_purchase_id, v_purchase_code;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_type_id := (v_item->>'cylinder_type_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;

    INSERT INTO public.purchase_items (purchase_id, cylinder_type_id, quantity, unit_price, total_price)
    VALUES (v_purchase_id, v_type_id, v_qty, v_unit_price, ROUND(v_qty * v_unit_price, 2));

    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, full_qty_delta, customer_held_delta, idempotency_key, notes, created_by
    ) VALUES (
      v_purchase_code, v_type_id, 'customer_sale', v_purchase_id, 'customer_sale_out',
      p_purchase_date, -v_qty, v_qty,
      'SALE_OUT_' || v_purchase_id::text || '_' || v_type_id::text,
      'Sale ' || v_purchase_code || ' to ' || v_customer.name,
      v_actor_id
    );
  END LOOP;

  IF COALESCE(p_deposit_amount, 0) > 0 THEN
    INSERT INTO public.deposits (
      customer_id, purchase_id, amount, status, payment_method, transaction_date, notes, created_by
    ) VALUES (
      p_customer_id, v_purchase_id, ROUND(p_deposit_amount, 2), 'held',
      COALESCE(NULLIF(p_deposit_payment_method, ''), 'cash'), p_purchase_date,
      'Deposit for sale ' || v_purchase_code, v_actor_id
    );
  END IF;

  IF COALESCE(p_payment_amount, 0) > 0 THEN
    INSERT INTO public.payments (
      customer_id, purchase_id, amount, payment_method, payment_date, status, notes, created_by
    ) VALUES (
      p_customer_id, v_purchase_id, ROUND(p_payment_amount, 2),
      COALESCE(NULLIF(p_payment_method, ''), 'cash'), p_purchase_date,
      CASE WHEN p_payment_amount >= v_total_gas THEN 'paid' ELSE 'partial' END,
      'Payment for sale ' || v_purchase_code, v_actor_id
    );
  END IF;

  v_address := COALESCE(
    NULLIF(CONCAT_WS(', ', NULLIF(TRIM(v_customer.street), ''), NULLIF(TRIM(v_customer.area1), ''), NULLIF(TRIM(v_customer.area2), ''), NULLIF(TRIM(v_customer.city), '')), ''),
    'Customer Delivery Address'
  );

  INSERT INTO public.deliveries (
    customer_id, purchase_id, delivery_date, delivery_address, latitude, longitude, status, notes, created_by
  ) VALUES (
    p_customer_id, v_purchase_id, p_purchase_date, v_address, v_customer.latitude, v_customer.longitude,
    CASE WHEN p_delivery_status = 'delivered' THEN 'delivered' ELSE 'pending' END,
    'Delivery for sale ' || v_purchase_code, v_actor_id
  )
  RETURNING id INTO v_delivery_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.delivery_items (delivery_id, cylinder_type_id, quantity)
    VALUES (v_delivery_id, (v_item->>'cylinder_type_id')::uuid, (v_item->>'quantity')::integer);
  END LOOP;

  IF COALESCE(p_empty_return_quantity, 0) > 0 AND p_empty_return_type_id IS NOT NULL THEN
    INSERT INTO public.cylinder_movements (
      customer_id, cylinder_type_id, quantity, movement_type, movement_date, reference_id, notes, created_by
    ) VALUES (
      p_customer_id, p_empty_return_type_id, p_empty_return_quantity, 'returned', p_purchase_date::timestamptz,
      v_purchase_id, 'Returned ' || p_empty_return_quantity || ' cylinders (' || COALESCE(v_ret_type_name, '') || ') on sale ' || v_purchase_code, v_actor_id
    )
    RETURNING id INTO v_mov_id;

    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, empty_qty_delta, customer_held_delta, idempotency_key, notes, created_by
    ) VALUES (
      v_purchase_code, p_empty_return_type_id, 'customer_return', v_purchase_id, 'customer_empty_return',
      p_purchase_date, p_empty_return_quantity, -p_empty_return_quantity,
      'SALE_RET_' || v_purchase_id::text || '_' || p_empty_return_type_id::text,
      'Empty cylinders returned with sale ' || v_purchase_code, v_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id, 'SALE_CREATED', 'purchases', v_purchase_id,
    jsonb_build_object('purchase_code', v_purchase_code, 'customer_id', p_customer_id, 'total_gas_amount', v_total_gas)
  );

  RETURN jsonb_build_object(
    'success', true,
    'purchase_id', v_purchase_id,
    'purchase_code', v_purchase_code,
    'total_gas_amount', v_total_gas
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_sale_transaction_v2(uuid, date, jsonb, numeric, numeric, numeric, text, numeric, text, text, text, integer, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_sale_transaction_v2(uuid, date, jsonb, numeric, numeric, numeric, text, numeric, text, text, text, integer, uuid, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_sale_transaction_v2(
  p_purchase_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_pur record;
  v_led record;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  SELECT * INTO v_pur FROM public.purchases WHERE id = p_purchase_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale record not found.';
  END IF;
  IF v_pur.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', true, 'purchase_id', p_purchase_id, 'status', 'cancelled');
  END IF;

  UPDATE public.purchases
  SET
    status = 'cancelled',
    return_amount = total_gas_amount,
    cancelled_at = now(),
    cancel_reason = COALESCE(NULLIF(TRIM(p_reason), ''), 'Sale cancelled'),
    updated_at = now()
  WHERE id = p_purchase_id;

  UPDATE public.deliveries
  SET status = 'cancelled', updated_at = now()
  WHERE purchase_id = p_purchase_id AND status <> 'cancelled';

  -- Reverse all ledger movements linked to this sale (both full out and any empty return)
  FOR v_led IN
    SELECT * FROM public.inventory_ledger
    WHERE source_id = p_purchase_id
      AND source_module IN ('customer_sale', 'customer_return')
      AND NOT EXISTS (SELECT 1 FROM public.inventory_ledger r WHERE r.reversal_of_id = public.inventory_ledger.id)
  LOOP
    INSERT INTO public.inventory_ledger (
      transaction_ref, cylinder_type_id, source_module, source_id, movement_type,
      transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta, customer_held_delta,
      reversal_of_id, idempotency_key, notes, created_by
    ) VALUES (
      'REV-' || v_pur.purchase_code,
      v_led.cylinder_type_id,
      'reversal',
      p_purchase_id,
      'customer_sale_reversal',
      CURRENT_DATE,
      -v_led.full_qty_delta,
      -v_led.empty_qty_delta,
      -v_led.damaged_qty_delta,
      -v_led.customer_held_delta,
      v_led.id,
      'REV_' || v_led.id::text,
      'Reversal for cancelled sale ' || v_pur.purchase_code || ': ' || COALESCE(NULLIF(TRIM(p_reason), ''), 'Cancelled'),
      v_actor_id
    );
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id, 'SALE_CANCELLED', 'purchases', p_purchase_id,
    jsonb_build_object('purchase_code', v_pur.purchase_code, 'reason', p_reason, 'total_gas_amount', v_pur.total_gas_amount)
  );

  RETURN jsonb_build_object('success', true, 'purchase_id', p_purchase_id, 'status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_sale_transaction_v2(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_sale_transaction_v2(uuid, text) TO authenticated, service_role;

-- ==============================================================================
-- 7. EXPENSES & FINANCIAL REPORTING RPCS (PHASES 5 & 6)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_expense_v2(
  p_title text,
  p_category text,
  p_classification text,
  p_amount numeric,
  p_expense_date date DEFAULT CURRENT_DATE,
  p_due_date date DEFAULT NULL,
  p_payment_date date DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_payment_status text DEFAULT 'paid',
  p_amount_paid numeric DEFAULT NULL,
  p_recurrence_type text DEFAULT 'one_time',
  p_is_loan_principal boolean DEFAULT false,
  p_description text DEFAULT NULL,
  p_receipt_storage_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_expense_id uuid;
  v_expense_code text;
  v_paid numeric(12,2);
  v_status text;
  v_rec_period text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;
  v_actor_id := auth.uid();

  IF TRIM(COALESCE(p_title, '')) = '' THEN
    RAISE EXCEPTION 'Expense title is required.';
  END IF;
  IF p_classification NOT IN ('business', 'personal') THEN
    RAISE EXCEPTION 'Classification must be business or personal.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero.';
  END IF;

  v_status := COALESCE(NULLIF(p_payment_status, ''), 'paid');
  IF v_status = 'paid' THEN
    v_paid := ROUND(p_amount, 2);
  ELSIF v_status = 'pending' THEN
    v_paid := 0;
  ELSE
    v_paid := LEAST(ROUND(p_amount, 2), GREATEST(0, ROUND(COALESCE(p_amount_paid, 0), 2)));
  END IF;

  v_status := CASE
    WHEN v_paid >= ROUND(p_amount, 2) THEN 'paid'
    WHEN v_paid > 0 THEN 'partial'
    ELSE 'pending'
  END;

  v_rec_period := CASE WHEN COALESCE(p_recurrence_type, 'one_time') <> 'one_time' THEN to_char(p_expense_date, 'YYYY-MM') ELSE NULL END;

  INSERT INTO public.expenses (
    title, category, classification, is_loan_principal, amount, amount_paid,
    expense_date, due_date, payment_date, payment_method, payment_status,
    recurrence_type, recurrence_period, description, receipt_storage_path, created_by
  ) VALUES (
    TRIM(p_title), LOWER(TRIM(p_category)), p_classification, COALESCE(p_is_loan_principal, false),
    ROUND(p_amount, 2), v_paid, p_expense_date, p_due_date,
    CASE WHEN v_paid > 0 THEN COALESCE(p_payment_date, p_expense_date) ELSE NULL END,
    COALESCE(NULLIF(p_payment_method, ''), 'cash'), v_status,
    COALESCE(NULLIF(p_recurrence_type, ''), 'one_time'), v_rec_period,
    NULLIF(TRIM(COALESCE(p_description, '')), ''), p_receipt_storage_path, v_actor_id
  )
  RETURNING id, expense_code INTO v_expense_id, v_expense_code;

  IF v_paid > 0 THEN
    INSERT INTO public.expense_payments (expense_id, amount, payment_method, payment_date, notes, created_by)
    VALUES (v_expense_id, v_paid, COALESCE(NULLIF(p_payment_method, ''), 'cash'), COALESCE(p_payment_date, p_expense_date), 'Initial expense payment', v_actor_id);
  END IF;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id, 'EXPENSE_CREATED', 'expenses', v_expense_id,
    jsonb_build_object('expense_code', v_expense_code, 'category', p_category, 'classification', p_classification, 'amount', ROUND(p_amount, 2))
  );

  RETURN jsonb_build_object('success', true, 'id', v_expense_id, 'expense_code', v_expense_code);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_expense_v2(text, text, text, numeric, date, date, date, text, text, numeric, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_expense_v2(text, text, text, numeric, date, date, date, text, text, numeric, text, boolean, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_financial_report_v2(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_start date;
  v_end date;
  v_gross_sales numeric(14,2) := 0;
  v_sales_discounts numeric(14,2) := 0;
  v_sales_returns numeric(14,2) := 0;
  v_net_sales numeric(14,2) := 0;
  v_supplier_purchases_total numeric(14,2) := 0;
  v_cogs numeric(14,2) := 0;
  v_gross_profit numeric(14,2) := 0;
  v_business_opex numeric(14,2) := 0;
  v_net_operating_profit numeric(14,2) := 0;
  v_personal_expenses numeric(14,2) := 0;
  v_loan_principal_paid numeric(14,2) := 0;
  v_customer_outstanding numeric(14,2) := 0;
  v_supplier_outstanding numeric(14,2) := 0;
  v_customer_deposits_held numeric(14,2) := 0;
  v_supplier_deposits_outstanding numeric(14,2) := 0;
  v_inventory_valuation numeric(14,2) := 0;
  v_cash_inflows numeric(14,2) := 0;
  v_cash_outflows numeric(14,2) := 0;
  v_missing_cost_records jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  v_start := COALESCE(p_start_date, date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)::date);
  v_end := COALESCE(p_end_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);

  -- 1. Sales Revenue, Discounts, Returns (Accrual by purchase_date)
  SELECT
    COALESCE(SUM(p.total_gas_amount + p.discount_amount), 0),
    COALESCE(SUM(p.discount_amount), 0),
    COALESCE(SUM(CASE WHEN p.status = 'cancelled' THEN COALESCE(NULLIF(p.return_amount, 0), p.total_gas_amount) ELSE p.return_amount END), 0),
    COALESCE(SUM(CASE WHEN p.status <> 'cancelled' THEN GREATEST(0, p.total_gas_amount - p.return_amount) ELSE 0 END), 0)
  INTO v_gross_sales, v_sales_discounts, v_sales_returns, v_net_sales
  FROM public.purchases p
  WHERE p.purchase_date BETWEEN v_start AND v_end;

  -- 2. Supplier Gas Purchases (excluding refundable deposits and cancelled bills)
  SELECT COALESCE(SUM(sp.total_amount - sp.deposit_total), 0)
  INTO v_supplier_purchases_total
  FROM public.supplier_purchases sp
  WHERE sp.status = 'confirmed'
    AND sp.invoice_date BETWEEN v_start AND v_end;

  -- 3. Weighted Average Unit Cost up to p_end_date (never invent missing costs)
  WITH wac AS (
    SELECT
      spi.cylinder_type_id,
      CASE WHEN SUM(spi.quantity) > 0 THEN ROUND(SUM(spi.total_price) / SUM(spi.quantity), 4) ELSE NULL END AS avg_cost
    FROM public.supplier_purchase_items spi
    JOIN public.supplier_purchases sp ON sp.id = spi.supplier_purchase_id
    WHERE sp.status = 'confirmed' AND sp.invoice_date <= v_end
    GROUP BY spi.cylinder_type_id
  ),
  sold_units AS (
    SELECT
      pi.cylinder_type_id,
      ct.name AS cylinder_name,
      SUM(pi.quantity)::integer AS qty_sold
    FROM public.purchase_items pi
    JOIN public.purchases p ON p.id = pi.purchase_id
    JOIN public.cylinder_types ct ON ct.id = pi.cylinder_type_id
    WHERE p.status <> 'cancelled'
      AND p.purchase_date BETWEEN v_start AND v_end
    GROUP BY pi.cylinder_type_id, ct.name
  )
  SELECT
    COALESCE(SUM(CASE WHEN w.avg_cost IS NOT NULL THEN ROUND(su.qty_sold * w.avg_cost, 2) ELSE 0 END), 0),
    COALESCE(
      jsonb_agg(
        jsonb_build_object('cylinder_type_id', su.cylinder_type_id, 'cylinder_name', su.cylinder_name, 'qty_sold', su.qty_sold)
      ) FILTER (WHERE w.avg_cost IS NULL),
      '[]'::jsonb
    )
  INTO v_cogs, v_missing_cost_records
  FROM sold_units su
  LEFT JOIN wac w ON w.cylinder_type_id = su.cylinder_type_id;

  v_gross_profit := ROUND(v_net_sales - v_cogs, 2);

  -- 4. Operating Expenses vs Personal Withdrawals vs Loan Principal
  SELECT
    COALESCE(SUM(CASE WHEN e.classification = 'business' AND e.is_loan_principal = false THEN e.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.classification = 'personal' THEN e.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.is_loan_principal = true THEN e.amount ELSE 0 END), 0)
  INTO v_business_opex, v_personal_expenses, v_loan_principal_paid
  FROM public.expenses e
  WHERE e.is_cancelled = false
    AND e.expense_date BETWEEN v_start AND v_end;

  v_net_operating_profit := ROUND(v_gross_profit - v_business_opex, 2);

  -- 5. Outstanding Balances (as of p_end_date)
  SELECT GREATEST(0,
    COALESCE((SELECT SUM(total_gas_amount) FROM public.purchases WHERE status <> 'cancelled' AND purchase_date <= v_end), 0)
    - COALESCE((SELECT SUM(amount) FROM public.payments WHERE payment_date <= v_end), 0)
  ) INTO v_customer_outstanding;

  SELECT COALESCE(SUM(outstanding_amount), 0)
  INTO v_supplier_outstanding
  FROM public.supplier_purchases
  WHERE status = 'confirmed' AND invoice_date <= v_end;

  -- 6. Refundable Deposits (Liabilities / Assets, NOT Revenue/Expense)
  SELECT
    COALESCE(SUM(CASE WHEN status IN ('given', 'held') THEN amount ELSE 0 END), 0)
    - COALESCE(SUM(CASE WHEN status IN ('refunded', 'adjusted') THEN amount ELSE 0 END), 0)
  INTO v_customer_deposits_held
  FROM public.deposits
  WHERE transaction_date <= v_end;

  SELECT COALESCE(SUM(outstanding_deposit), 0)
  INTO v_supplier_deposits_outstanding
  FROM public.supplier_cylinder_deposits
  WHERE status IN ('open', 'partially_settled') AND deposit_date <= v_end;

  -- 7. Closing Inventory Valuation (Weighted Average Cost * Closing Full Stock)
  WITH wac AS (
    SELECT
      spi.cylinder_type_id,
      CASE WHEN SUM(spi.quantity) > 0 THEN SUM(spi.total_price) / SUM(spi.quantity) ELSE 0 END AS avg_cost
    FROM public.supplier_purchase_items spi
    JOIN public.supplier_purchases sp ON sp.id = spi.supplier_purchase_id
    WHERE sp.status = 'confirmed' AND sp.invoice_date <= v_end
    GROUP BY spi.cylinder_type_id
  ),
  closing_stock AS (
    SELECT
      ct.id AS cylinder_type_id,
      GREATEST(0, COALESCE(iob.opening_full_quantity, 0) + COALESCE(SUM(il.full_qty_delta), 0)) AS full_qty
    FROM public.cylinder_types ct
    LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
    LEFT JOIN public.inventory_ledger il ON il.cylinder_type_id = ct.id AND il.transaction_date <= v_end
    WHERE ct.is_active = true
    GROUP BY ct.id, iob.opening_full_quantity
  )
  SELECT COALESCE(SUM(ROUND(cs.full_qty * COALESCE(w.avg_cost, 0), 2)), 0)
  INTO v_inventory_valuation
  FROM closing_stock cs
  LEFT JOIN wac w ON w.cylinder_type_id = cs.cylinder_type_id;

  -- 8. Cash Flow (Actual cash/bank inflows vs outflows in period)
  SELECT
    COALESCE((SELECT SUM(amount) FROM public.payments WHERE payment_date BETWEEN v_start AND v_end), 0)
    + COALESCE((SELECT SUM(amount) FROM public.deposits WHERE status IN ('given', 'held') AND transaction_date BETWEEN v_start AND v_end), 0)
    + COALESCE((SELECT SUM(settlement_amount) FROM public.supplier_deposit_settlements WHERE settlement_type IN ('cash_refund', 'bank_refund') AND settlement_date BETWEEN v_start AND v_end), 0)
  INTO v_cash_inflows;

  SELECT
    COALESCE((SELECT SUM(spay.amount) FROM public.supplier_payments spay JOIN public.supplier_purchases sp ON sp.id = spay.supplier_purchase_id WHERE sp.status <> 'cancelled' AND spay.payment_date BETWEEN v_start AND v_end), 0)
    + COALESCE((SELECT SUM(ep.amount) FROM public.expense_payments ep JOIN public.expenses e ON e.id = ep.expense_id WHERE e.is_cancelled = false AND ep.payment_date BETWEEN v_start AND v_end), 0)
    + COALESCE((SELECT SUM(amount) FROM public.deposits WHERE status = 'refunded' AND transaction_date BETWEEN v_start AND v_end), 0)
  INTO v_cash_outflows;

  RETURN jsonb_build_object(
    'start_date', v_start,
    'end_date', v_end,
    'costing_method', 'weighted_average',
    'gross_sales_revenue', v_gross_sales,
    'sales_discounts', v_sales_discounts,
    'sales_returns', v_sales_returns,
    'net_sales', v_net_sales,
    'total_supplier_purchases', v_supplier_purchases_total,
    'cost_of_goods_sold', v_cogs,
    'gross_profit', v_gross_profit,
    'operating_expenses', v_business_opex,
    'net_operating_profit', v_net_operating_profit,
    'personal_expenses', v_personal_expenses,
    'loan_principal_repayments', v_loan_principal_paid,
    'customer_outstanding_balances', v_customer_outstanding,
    'supplier_outstanding_balances', v_supplier_outstanding,
    'customer_deposits_held', GREATEST(0, v_customer_deposits_held),
    'supplier_deposits_refundable', v_supplier_deposits_outstanding,
    'inventory_valuation', v_inventory_valuation,
    'cash_inflows', v_cash_inflows,
    'cash_outflows', v_cash_outflows,
    'net_cash_movement', ROUND(v_cash_inflows - v_cash_outflows, 2),
    'missing_cost_records', v_missing_cost_records
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_financial_report_v2(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_financial_report_v2(date, date) TO authenticated, service_role;

COMMIT;
