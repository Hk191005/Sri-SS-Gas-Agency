-- ==============================================================================
-- ROLLBACK: 20261209000004_v2_unrestricted_opening_balances.sql
-- Restores the original 20260828000010 update_inventory_opening_balances RPC
-- cleanly while keeping all saved opening balance rows intact.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.update_inventory_opening_balances(p_balances jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_item jsonb;
  v_type_id uuid;
  v_quantity integer;
  v_old_quantity integer;
  v_type_name text;
  v_result jsonb := '[]'::jsonb;
  v_updated_row public.inventory_opening_balances%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only active administrators can update opening inventory balances.';
  END IF;

  IF jsonb_typeof(p_balances) <> 'array' OR jsonb_array_length(p_balances) = 0 THEN
    RAISE EXCEPTION 'Invalid payload: Expected a non-empty array of balance updates.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_balances)
  LOOP
    v_type_id := (v_item ->> 'cylinder_type_id')::uuid;
    v_quantity := (v_item ->> 'opening_full_quantity')::integer;

    IF v_type_id IS NULL THEN
      RAISE EXCEPTION 'cylinder_type_id cannot be null.';
    END IF;

    IF v_quantity IS NULL OR v_quantity < 0 THEN
      RAISE EXCEPTION 'opening_full_quantity must be a non-negative integer for cylinder type %.', v_type_id;
    END IF;

    SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = v_type_id;
    IF v_type_name IS NULL THEN
      RAISE EXCEPTION 'Cylinder type ID % does not exist.', v_type_id;
    END IF;

    SELECT opening_full_quantity INTO v_old_quantity
    FROM public.inventory_opening_balances
    WHERE cylinder_type_id = v_type_id;

    INSERT INTO public.inventory_opening_balances (cylinder_type_id, opening_full_quantity, updated_by, updated_at)
    VALUES (v_type_id, v_quantity, auth.uid(), now())
    ON CONFLICT (cylinder_type_id)
    DO UPDATE SET
      opening_full_quantity = EXCLUDED.opening_full_quantity,
      updated_by = auth.uid(),
      updated_at = now()
    RETURNING * INTO v_updated_row;

    IF v_old_quantity IS DISTINCT FROM v_quantity THEN
      INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata, created_at)
      VALUES (
        auth.uid(),
        'opening_stock_updated',
        'inventory_opening_balances',
        v_updated_row.id,
        jsonb_build_object(
          'cylinder_type_id', v_type_id,
          'cylinder_type_name', v_type_name,
          'previous_opening_quantity', COALESCE(v_old_quantity, 0),
          'new_opening_quantity', v_quantity
        ),
        now()
      );
    END IF;

    v_result := v_result || to_jsonb(v_updated_row);
  END LOOP;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_inventory_opening_balances(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_inventory_opening_balances(jsonb) TO authenticated, service_role;

COMMIT;
