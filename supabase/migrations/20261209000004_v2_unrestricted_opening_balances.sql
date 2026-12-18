-- ==============================================================================
-- SRI SS GAS AGENCY V2.0 — UNRESTRICTED OPENING BALANCES (FULL, EMPTY, DAMAGED)
-- Allows administrators to freely enter and update opening stock (>= 0, including 0)
-- across full, empty, and damaged cylinder balances without transaction-minimum
-- restrictions. Historical records are preserved untouched and audit logs capture
-- every opening balance adjustment.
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
  v_full integer;
  v_empty integer;
  v_damaged integer;
  v_old_row public.inventory_opening_balances%ROWTYPE;
  v_has_old boolean := false;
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
    v_full := (v_item ->> 'opening_full_quantity')::integer;

    IF v_type_id IS NULL THEN
      RAISE EXCEPTION 'cylinder_type_id cannot be null.';
    END IF;

    IF v_full IS NULL OR v_full < 0 THEN
      RAISE EXCEPTION 'opening_full_quantity must be a non-negative whole integer for cylinder type %.', v_type_id;
    END IF;

    IF v_item ? 'opening_empty_quantity' AND (v_item ->> 'opening_empty_quantity') IS NOT NULL THEN
      v_empty := (v_item ->> 'opening_empty_quantity')::integer;
      IF v_empty < 0 THEN
        RAISE EXCEPTION 'opening_empty_quantity must be a non-negative whole integer for cylinder type %.', v_type_id;
      END IF;
    ELSE
      v_empty := NULL;
    END IF;

    IF v_item ? 'opening_damaged_quantity' AND (v_item ->> 'opening_damaged_quantity') IS NOT NULL THEN
      v_damaged := (v_item ->> 'opening_damaged_quantity')::integer;
      IF v_damaged < 0 THEN
        RAISE EXCEPTION 'opening_damaged_quantity must be a non-negative whole integer for cylinder type %.', v_type_id;
      END IF;
    ELSE
      v_damaged := NULL;
    END IF;

    SELECT name INTO v_type_name FROM public.cylinder_types WHERE id = v_type_id;
    IF v_type_name IS NULL THEN
      RAISE EXCEPTION 'Cylinder type ID % does not exist.', v_type_id;
    END IF;

    SELECT * INTO v_old_row
    FROM public.inventory_opening_balances
    WHERE cylinder_type_id = v_type_id;
    v_has_old := FOUND;

    -- Default omitted empty/damaged fields to existing value (or 0 if new row)
    v_empty := COALESCE(v_empty, CASE WHEN v_has_old THEN v_old_row.opening_empty_quantity ELSE 0 END, 0);
    v_damaged := COALESCE(v_damaged, CASE WHEN v_has_old THEN v_old_row.opening_damaged_quantity ELSE 0 END, 0);

    INSERT INTO public.inventory_opening_balances (
      cylinder_type_id,
      opening_full_quantity,
      opening_empty_quantity,
      opening_damaged_quantity,
      updated_by,
      updated_at
    )
    VALUES (v_type_id, v_full, v_empty, v_damaged, auth.uid(), now())
    ON CONFLICT (cylinder_type_id)
    DO UPDATE SET
      opening_full_quantity = EXCLUDED.opening_full_quantity,
      opening_empty_quantity = EXCLUDED.opening_empty_quantity,
      opening_damaged_quantity = EXCLUDED.opening_damaged_quantity,
      updated_by = auth.uid(),
      updated_at = now()
    RETURNING * INTO v_updated_row;

    IF NOT v_has_old
       OR v_old_row.opening_full_quantity IS DISTINCT FROM v_full
       OR v_old_row.opening_empty_quantity IS DISTINCT FROM v_empty
       OR v_old_row.opening_damaged_quantity IS DISTINCT FROM v_damaged THEN
      INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, metadata, created_at)
      VALUES (
        auth.uid(),
        'opening_stock_updated',
        'inventory_opening_balances',
        v_updated_row.id,
        jsonb_build_object(
          'cylinder_type_id', v_type_id,
          'cylinder_type_name', v_type_name,
          'previous_opening_quantity', CASE WHEN v_has_old THEN v_old_row.opening_full_quantity ELSE 0 END,
          'new_opening_quantity', v_full,
          'previous_opening_empty', CASE WHEN v_has_old THEN v_old_row.opening_empty_quantity ELSE 0 END,
          'new_opening_empty', v_empty,
          'previous_opening_damaged', CASE WHEN v_has_old THEN v_old_row.opening_damaged_quantity ELSE 0 END,
          'new_opening_damaged', v_damaged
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
