-- ==============================================================================
-- SRI SS GAS AGENCY V2.0 — PHYSICAL INVENTORY CUTOVER RECONCILIATION
-- Provides an atomic, idempotent administrative cutover workflow allowing
-- verified physical counts (full, empty, damaged) on a documented cutover date
-- without overwriting historical transactions or fabricating financial losses.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.reconcile_inventory_cutover_v2(
  p_cutover_date date,
  p_balances jsonb,
  p_reason text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_item jsonb;
  v_type_id uuid;
  v_type_name text;
  v_target_full integer;
  v_target_empty integer;
  v_target_damaged integer;
  v_sys_full integer;
  v_sys_empty integer;
  v_sys_damaged integer;
  v_delta_full integer;
  v_delta_empty integer;
  v_delta_damaged integer;
  v_clean_reason text;
  v_cutover_tag text;
  v_summary jsonb := '[]'::jsonb;
  v_applied_count integer := 0;
  v_dedup_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_cutover_date IS NULL THEN
    RAISE EXCEPTION 'A documented cutover date is required.';
  END IF;

  v_clean_reason := TRIM(COALESCE(p_reason, ''));
  IF LENGTH(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'A descriptive administrative audit reason is required (min 5 characters).';
  END IF;

  IF p_balances IS NULL OR jsonb_typeof(p_balances) <> 'array' OR jsonb_array_length(p_balances) = 0 THEN
    RAISE EXCEPTION 'Expected a non-empty array of physical cylinder balances.';
  END IF;

  v_cutover_tag := to_char(p_cutover_date, 'YYYYMMDD');

  -- Serialize concurrent cutover submissions for the exact same cutover date
  PERFORM pg_advisory_xact_lock(hashtext('CUTOVER_' || v_cutover_tag));

  IF p_idempotency_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'INVENTORY_CUTOVER_RECONCILED'
      AND metadata->>'idempotency_key' = p_idempotency_key
  ) THEN
    RETURN jsonb_build_object(
      'success', true,
      'deduplicated', true,
      'cutover_date', p_cutover_date,
      'applied_count', 0,
      'deduplicated_count', jsonb_array_length(p_balances)
    );
  END IF;

  -- Prevent duplicate reconciliation on the same documented cutover date (even for 0-delta verifications)
  IF EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'INVENTORY_CUTOVER_RECONCILED'
      AND metadata->>'cutover_date' = p_cutover_date::text
      AND COALESCE((metadata->>'applied_count')::integer, 0) > 0
  ) THEN
    RETURN jsonb_build_object(
      'success', true,
      'deduplicated', true,
      'cutover_date', p_cutover_date,
      'applied_count', 0,
      'deduplicated_count', jsonb_array_length(p_balances)
    );
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_balances)
  LOOP
    v_type_id := (v_item->>'cylinder_type_id')::uuid;
    v_target_full := (v_item->>'physical_full')::integer;
    v_target_empty := COALESCE((v_item->>'physical_empty')::integer, 0);
    v_target_damaged := COALESCE((v_item->>'physical_damaged')::integer, 0);

    IF v_type_id IS NULL THEN
      RAISE EXCEPTION 'cylinder_type_id cannot be null.';
    END IF;
    IF v_target_full IS NULL OR v_target_full < 0 OR v_target_empty < 0 OR v_target_damaged < 0 THEN
      RAISE EXCEPTION 'Verified physical stock quantities must be non-negative integers.';
    END IF;

    SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = v_type_id;
    IF v_type_name IS NULL THEN
      RAISE EXCEPTION 'Cylinder type ID % does not exist.', v_type_id;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(v_type_id::text));

    -- Prevent duplicate cutover adjustments for the same cylinder type & cutover date
    IF EXISTS (
      SELECT 1 FROM public.inventory_ledger
      WHERE cylinder_type_id = v_type_id
        AND transaction_date = p_cutover_date
        AND source_module = 'adjustment'
        AND idempotency_key LIKE 'CUTOVER_' || v_cutover_tag || '_' || v_type_id::text || '_%'
    ) THEN
      v_dedup_count := v_dedup_count + 1;
      v_summary := v_summary || jsonb_build_object(
        'cylinder_type_id', v_type_id,
        'name', v_type_name,
        'status', 'already_reconciled_on_date'
      );
      CONTINUE;
    END IF;

    -- Derive system stock as of p_cutover_date (preserving historical ledger intact)
    SELECT
      COALESCE(iob.opening_full_quantity, 0) + COALESCE(SUM(il.full_qty_delta), 0),
      COALESCE(iob.opening_empty_quantity, 0) + COALESCE(SUM(il.empty_qty_delta), 0),
      COALESCE(iob.opening_damaged_quantity, 0) + COALESCE(SUM(il.damaged_qty_delta), 0)
    INTO v_sys_full, v_sys_empty, v_sys_damaged
    FROM public.cylinder_types ct
    LEFT JOIN public.inventory_opening_balances iob ON iob.cylinder_type_id = ct.id
    LEFT JOIN public.inventory_ledger il
      ON il.cylinder_type_id = ct.id
     AND il.transaction_date <= p_cutover_date
    WHERE ct.id = v_type_id
    GROUP BY iob.opening_full_quantity, iob.opening_empty_quantity, iob.opening_damaged_quantity;

    v_delta_full := v_target_full - COALESCE(v_sys_full, 0);
    v_delta_empty := v_target_empty - COALESCE(v_sys_empty, 0);
    v_delta_damaged := v_target_damaged - COALESCE(v_sys_damaged, 0);

    IF v_delta_full <> 0 OR v_delta_empty <> 0 THEN
      INSERT INTO public.inventory_ledger (
        transaction_ref, cylinder_type_id, source_module, movement_type,
        transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta,
        unit_cost, idempotency_key, notes, created_by
      ) VALUES (
        'CUTOVER-' || v_cutover_tag,
        v_type_id,
        'adjustment',
        CASE WHEN (v_delta_full + v_delta_empty) >= 0 THEN 'adjustment_in' ELSE 'adjustment_out' END,
        p_cutover_date,
        v_delta_full,
        v_delta_empty,
        0,
        NULL, -- Do not fabricate historical cost or auto-recognize financial loss
        'CUTOVER_' || v_cutover_tag || '_' || v_type_id::text || '_FE',
        'Cutover physical reconciliation (' || v_type_name || '): ' || v_clean_reason,
        v_actor_id
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    IF v_delta_damaged <> 0 THEN
      INSERT INTO public.inventory_ledger (
        transaction_ref, cylinder_type_id, source_module, movement_type,
        transaction_date, full_qty_delta, empty_qty_delta, damaged_qty_delta,
        unit_cost, idempotency_key, notes, created_by
      ) VALUES (
        'CUTOVER-' || v_cutover_tag,
        v_type_id,
        'adjustment',
        CASE WHEN v_delta_damaged > 0 THEN 'damaged_mark' ELSE 'damaged_repair' END,
        p_cutover_date,
        0,
        0,
        v_delta_damaged,
        NULL,
        'CUTOVER_' || v_cutover_tag || '_' || v_type_id::text || '_DMG',
        'Cutover physical damaged count (' || v_type_name || '): ' || v_clean_reason,
        v_actor_id
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_applied_count := v_applied_count + 1;
    v_summary := v_summary || jsonb_build_object(
      'cylinder_type_id', v_type_id,
      'name', v_type_name,
      'before', jsonb_build_object('full', COALESCE(v_sys_full, 0), 'empty', COALESCE(v_sys_empty, 0), 'damaged', COALESCE(v_sys_damaged, 0)),
      'after', jsonb_build_object('full', v_target_full, 'empty', v_target_empty, 'damaged', v_target_damaged),
      'delta', jsonb_build_object('full', v_delta_full, 'empty', v_delta_empty, 'damaged', v_delta_damaged)
    );
  END LOOP;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_id,
    'INVENTORY_CUTOVER_RECONCILED',
    'inventory_ledger',
    NULL,
    jsonb_build_object(
      'cutover_date', p_cutover_date,
      'reason', v_clean_reason,
      'idempotency_key', p_idempotency_key,
      'applied_count', v_applied_count,
      'deduplicated_count', v_dedup_count,
      'items', v_summary
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'cutover_date', p_cutover_date,
    'applied_count', v_applied_count,
    'deduplicated_count', v_dedup_count,
    'items', v_summary
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reconcile_inventory_cutover_v2(date, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_inventory_cutover_v2(date, jsonb, text, text) TO authenticated, service_role;

COMMIT;
