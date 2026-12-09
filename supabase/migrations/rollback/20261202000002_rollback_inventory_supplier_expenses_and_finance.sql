-- Rollback Script for 20261202000002_v2_inventory_supplier_expenses_and_finance.sql
-- Drops V2 RPCs first. New V2 tables (inventory_ledger, supplier_cylinder_deposits, supplier_deposit_settlements,
-- expenses, expense_payments) are archived rather than dropped automatically if they contain rows.

BEGIN;

-- 1. Drop V2 RPC functions (matching exact parameter signatures)
DROP FUNCTION IF EXISTS public.get_financial_report_v2(date, date);
DROP FUNCTION IF EXISTS public.create_expense_v2(text, text, text, numeric, date, date, date, text, text, numeric, text, boolean, text, text);
DROP FUNCTION IF EXISTS public.cancel_sale_transaction_v2(uuid, text);
DROP FUNCTION IF EXISTS public.create_sale_transaction_v2(uuid, date, jsonb, numeric, numeric, numeric, text, numeric, text, text, text, integer, uuid, boolean, text);
DROP FUNCTION IF EXISTS public.cancel_supplier_purchase(uuid, text);
DROP FUNCTION IF EXISTS public.add_supplier_payment_v2(uuid, numeric, text, date, text);
DROP FUNCTION IF EXISTS public.record_supplier_empty_return_v2(uuid, integer, text, numeric, date, text, text);
DROP FUNCTION IF EXISTS public.create_supplier_purchase_v2(text, uuid, text, text, date, jsonb, numeric, numeric, numeric, numeric, text, text, text, jsonb, text);
DROP FUNCTION IF EXISTS public.record_inventory_adjustment_v2(uuid, text, integer, date, text, boolean, text);
DROP FUNCTION IF EXISTS public.record_cylinder_return_v2(uuid, uuid, integer, text, date, text, text);
DROP FUNCTION IF EXISTS public.get_monthly_inventory_report(date, date);

-- 2. Safety guard before dropping V2 tables: only drop if empty to prevent accidental data loss
DO $$
DECLARE
  v_cnt bigint;
BEGIN
  IF to_regclass('public.expense_payments') IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM public.expense_payments;
    IF v_cnt = 0 THEN DROP TABLE public.expense_payments; ELSE RAISE NOTICE 'Preserved non-empty public.expense_payments (% rows)', v_cnt; END IF;
  END IF;
  IF to_regclass('public.expenses') IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM public.expenses;
    IF v_cnt = 0 THEN
      DROP TABLE public.expenses;
      DROP FUNCTION IF EXISTS public.generate_expense_code();
      DROP SEQUENCE IF EXISTS public.expense_code_seq;
    ELSE
      RAISE NOTICE 'Preserved non-empty public.expenses (% rows)', v_cnt;
    END IF;
  END IF;
  IF to_regclass('public.supplier_deposit_settlements') IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM public.supplier_deposit_settlements;
    IF v_cnt = 0 THEN DROP TABLE public.supplier_deposit_settlements; ELSE RAISE NOTICE 'Preserved non-empty public.supplier_deposit_settlements (% rows)', v_cnt; END IF;
  END IF;
  IF to_regclass('public.supplier_cylinder_deposits') IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM public.supplier_cylinder_deposits;
    IF v_cnt = 0 THEN DROP TABLE public.supplier_cylinder_deposits; ELSE RAISE NOTICE 'Preserved non-empty public.supplier_cylinder_deposits (% rows)', v_cnt; END IF;
  END IF;
  IF to_regclass('public.inventory_ledger') IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM public.inventory_ledger;
    IF v_cnt = 0 THEN DROP TABLE public.inventory_ledger; ELSE RAISE NOTICE 'Preserved non-empty public.inventory_ledger (% rows)', v_cnt; END IF;
  END IF;
END $$;

COMMIT;
