-- ==============================================================================
-- SRI SS GAS AGENCY V2.0 — MIGRATION 01
-- Security Hardening, Audit Log Immutability, Storage Buckets, Rate Limiting,
-- Selective Customer Proof Export RPC, and Server-Side Customer Search RPC.
-- Strictly non-destructive and backward-compatible.
-- ==============================================================================

BEGIN;

-- 1. Enable pg_trgm in extensions schema for fast case-insensitive partial search
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- 2. Protect audit_logs from modification or deletion (Phase 9.16)
DROP POLICY IF EXISTS "Admin access audit_logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admin select audit_logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admin insert audit_logs" ON public.audit_logs;

CREATE POLICY "Admin select audit_logs"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admin insert audit_logs"
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- 3. Persistent Server-Side Rate Limiting Table & Helper (Phase 9.9)
CREATE TABLE IF NOT EXISTS public.rate_limit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_events_lookup
  ON public.rate_limit_events(user_id, action, created_at DESC);

ALTER TABLE public.rate_limit_events ENABLE ROW LEVEL SECURITY;

-- Deny all direct client access to rate_limit_events; managed solely by SECURITY DEFINER functions
DROP POLICY IF EXISTS "No direct access to rate_limit_events" ON public.rate_limit_events;
CREATE POLICY "No direct access to rate_limit_events"
  ON public.rate_limit_events
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_action text,
  p_max_requests integer DEFAULT 30,
  p_window_seconds integer DEFAULT 60
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid;
  v_count integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Prune stale events older than 24 hours opportunistically
  DELETE FROM public.rate_limit_events
  WHERE created_at < now() - interval '24 hours';

  SELECT COUNT(*)
  INTO v_count
  FROM public.rate_limit_events
  WHERE user_id = v_user_id
    AND action = p_action
    AND created_at >= now() - make_interval(secs => GREATEST(1, p_window_seconds));

  IF v_count >= GREATEST(1, p_max_requests) THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Too many % requests. Please wait a moment and try again.', p_action;
  END IF;

  INSERT INTO public.rate_limit_events (user_id, action, created_at)
  VALUES (v_user_id, p_action, now());
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- 4. Ensure Private Storage Buckets Exist for supplier-bills & expense-receipts (Phase 9.6)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('supplier-bills', 'supplier-bills', false, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf']),
  ('expense-receipts', 'expense-receipts', false, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];

DROP POLICY IF EXISTS "Admin Storage Access supplier-bills" ON storage.objects;
CREATE POLICY "Admin Storage Access supplier-bills"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (bucket_id = 'supplier-bills' AND public.is_admin())
  WITH CHECK (bucket_id = 'supplier-bills' AND public.is_admin());

DROP POLICY IF EXISTS "Admin Storage Access expense-receipts" ON storage.objects;
CREATE POLICY "Admin Storage Access expense-receipts"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (bucket_id = 'expense-receipts' AND public.is_admin())
  WITH CHECK (bucket_id = 'expense-receipts' AND public.is_admin());

-- 5. Fix typo in existing update_supplier_purchase (GREATER -> GREATEST)
CREATE OR REPLACE FUNCTION public.update_supplier_purchase(
  p_purchase_id uuid,
  p_supplier_name text,
  p_supplier_company_id uuid DEFAULT NULL::uuid,
  p_invoice_number text DEFAULT NULL::text,
  p_invoice_date date DEFAULT CURRENT_DATE,
  p_tax_amount numeric DEFAULT 0,
  p_notes text DEFAULT NULL::text,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_total_paid NUMERIC := 0;
  v_subtotal NUMERIC := 0;
  v_total_amount NUMERIC := 0;
  v_outstanding NUMERIC := 0;
  v_item JSONB;
  v_clean_supplier TEXT;
  v_clean_invoice TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  v_user_id := auth.uid();
  v_clean_supplier := TRIM(COALESCE(p_supplier_name, ''));
  v_clean_invoice := TRIM(COALESCE(p_invoice_number, ''));

  IF v_clean_supplier = '' THEN
    RAISE EXCEPTION 'Supplier name is required.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.supplier_purchases WHERE id = p_purchase_id) THEN
    RAISE EXCEPTION 'Supplier purchase not found.';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_total_paid
  FROM public.supplier_payments
  WHERE supplier_purchase_id = p_purchase_id;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one cylinder line item is required.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF (v_item->>'quantity')::INT <= 0 THEN
      RAISE EXCEPTION 'All line item quantities must be greater than zero.';
    END IF;
    IF (v_item->>'unit_price')::NUMERIC < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative.';
    END IF;
    v_subtotal := v_subtotal + ((v_item->>'quantity')::INT * (v_item->>'unit_price')::NUMERIC);
  END LOOP;

  v_total_amount := ROUND(v_subtotal + COALESCE(p_tax_amount, 0), 2);

  IF v_total_amount < v_total_paid THEN
    RAISE EXCEPTION 'Purchase total (₹%) cannot be lower than the amount already paid (₹%).', v_total_amount, v_total_paid;
  END IF;

  v_outstanding := GREATEST(0, v_total_amount - v_total_paid);

  UPDATE public.supplier_purchases
  SET
    supplier_name = v_clean_supplier,
    supplier_company_id = p_supplier_company_id,
    invoice_number = CASE WHEN v_clean_invoice <> '' THEN v_clean_invoice ELSE invoice_number END,
    invoice_date = p_invoice_date,
    subtotal = ROUND(v_subtotal, 2),
    tax_amount = ROUND(COALESCE(p_tax_amount, 0), 2),
    total_amount = v_total_amount,
    amount_paid = v_total_paid,
    outstanding_amount = v_outstanding,
    notes = p_notes,
    updated_at = now()
  WHERE id = p_purchase_id;

  DELETE FROM public.supplier_purchase_items
  WHERE supplier_purchase_id = p_purchase_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.supplier_purchase_items (
      supplier_purchase_id,
      cylinder_type_id,
      quantity,
      unit_price,
      tax_amount,
      total_price
    ) VALUES (
      p_purchase_id,
      (v_item->>'cylinder_type_id')::UUID,
      (v_item->>'quantity')::INT,
      (v_item->>'unit_price')::NUMERIC,
      COALESCE((v_item->>'tax_amount')::NUMERIC, 0),
      ROUND((v_item->>'quantity')::INT * (v_item->>'unit_price')::NUMERIC, 2)
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    user_id, action, entity_type, entity_id, metadata
  ) VALUES (
    v_user_id,
    'supplier_purchase_updated',
    'supplier_purchases',
    p_purchase_id,
    jsonb_build_object(
      'total_amount', v_total_amount,
      'items_count', jsonb_array_length(p_items),
      'outstanding', v_outstanding
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'purchase_id', p_purchase_id,
    'total_amount', v_total_amount,
    'outstanding_amount', v_outstanding
  );
END;
$function$;

-- 6. Phase 2 Indexes for Fast Case-Insensitive Partial Customer Search
CREATE INDEX IF NOT EXISTS idx_customers_trgm_name ON public.customers USING gin (name extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_code ON public.customers USING gin (customer_code extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_phone ON public.customers USING gin (phone extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_company ON public.customers USING gin (company_name extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_area1 ON public.customers USING gin (area1 extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_street ON public.customers USING gin (street extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_city ON public.customers USING gin (city extensions.gin_trgm_ops);

-- 7. Phase 2 Server-Side Paginated Customer Search RPC
CREATE OR REPLACE FUNCTION public.search_customers_for_sale(
  p_query text DEFAULT '',
  p_include_inactive boolean DEFAULT false,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_clean_query text;
  v_pattern text;
  v_limit integer;
  v_offset integer;
  v_total_count integer;
  v_customers jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset := GREATEST(COALESCE(p_offset, 0), 0);
  v_clean_query := TRIM(COALESCE(p_query, ''));
  -- Escape LIKE wildcards
  v_pattern := '%' || replace(replace(replace(v_clean_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  WITH matched AS (
    SELECT
      c.id,
      c.customer_code,
      c.customer_type,
      c.name,
      c.company_name,
      c.contact_person_name,
      c.phone,
      c.alternate_phone,
      c.street,
      c.area1,
      c.area2,
      c.city,
      c.district,
      c.pincode,
      c.is_active,
      c.deleted_at,
      CASE
        WHEN v_clean_query = '' THEN 0
        WHEN LOWER(c.customer_code) = LOWER(v_clean_query) OR c.phone = v_clean_query THEN 1
        WHEN LOWER(c.name) LIKE LOWER(v_clean_query) || '%' OR LOWER(c.customer_code) LIKE LOWER(v_clean_query) || '%' THEN 2
        ELSE 3
      END AS match_rank
    FROM public.customers c
    WHERE c.deleted_at IS NULL
      AND (p_include_inactive IS TRUE OR c.is_active = true)
      AND (
        v_clean_query = ''
        OR c.name ILIKE v_pattern ESCAPE '\'
        OR c.customer_code ILIKE v_pattern ESCAPE '\'
        OR c.phone ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.alternate_phone, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.company_name, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.contact_person_name, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.street, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.area1, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.area2, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.city, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.pincode, '') ILIKE v_pattern ESCAPE '\'
      )
  )
  SELECT COUNT(*) INTO v_total_count FROM matched;

  WITH matched_page AS (
    SELECT
      c.id,
      c.customer_code,
      c.customer_type,
      c.name,
      c.company_name,
      c.contact_person_name,
      c.phone,
      c.alternate_phone,
      c.street,
      c.area1,
      c.area2,
      c.city,
      c.district,
      c.pincode,
      c.is_active,
      c.deleted_at
    FROM public.customers c
    WHERE c.deleted_at IS NULL
      AND (p_include_inactive IS TRUE OR c.is_active = true)
      AND (
        v_clean_query = ''
        OR c.name ILIKE v_pattern ESCAPE '\'
        OR c.customer_code ILIKE v_pattern ESCAPE '\'
        OR c.phone ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.alternate_phone, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.company_name, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.contact_person_name, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.street, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.area1, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.area2, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.city, '') ILIKE v_pattern ESCAPE '\'
        OR COALESCE(c.pincode, '') ILIKE v_pattern ESCAPE '\'
      )
    ORDER BY
      CASE
        WHEN v_clean_query = '' THEN 0
        WHEN LOWER(c.customer_code) = LOWER(v_clean_query) OR c.phone = v_clean_query THEN 1
        WHEN LOWER(c.name) LIKE LOWER(v_clean_query) || '%' OR LOWER(c.customer_code) LIKE LOWER(v_clean_query) || '%' THEN 2
        ELSE 3
      END ASC,
      c.name ASC,
      c.customer_code ASC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(matched_page.*)), '[]'::jsonb)
  INTO v_customers
  FROM matched_page;

  RETURN jsonb_build_object(
    'customers', v_customers,
    'total_count', v_total_count,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total_count
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.search_customers_for_sale(text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_customers_for_sale(text, boolean, integer, integer) TO authenticated, service_role;

-- 8. Phase 1 Server-Side Selective Customer Proof Export Validation & Audit RPC
CREATE OR REPLACE FUNCTION public.prepare_customer_proof_export(
  p_customer_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_id uuid;
  v_distinct_ids uuid[];
  v_invalid_ids uuid[];
  v_customers jsonb;
  v_documents jsonb;
  v_eligible_ids uuid[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required for customer proof exports.';
  END IF;

  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Enforce persistent server-side rate limit (max 20 exports per 5 minutes)
  PERFORM public.check_rate_limit('customer_proof_export', 20, 300);

  IF p_customer_ids IS NOT NULL AND array_length(p_customer_ids, 1) > 0 THEN
    SELECT ARRAY(SELECT DISTINCT unnest(p_customer_ids)) INTO v_distinct_ids;

    SELECT ARRAY(
      SELECT req_id
      FROM unnest(v_distinct_ids) AS req_id
      WHERE NOT EXISTS (
        SELECT 1 FROM public.customers c
        WHERE c.id = req_id AND c.is_active = true AND c.deleted_at IS NULL
      )
    ) INTO v_invalid_ids;

    SELECT ARRAY(
      SELECT c.id
      FROM public.customers c
      WHERE c.id = ANY(v_distinct_ids)
        AND c.is_active = true
        AND c.deleted_at IS NULL
      ORDER BY LOWER(c.name) ASC, c.customer_code ASC
    ) INTO v_eligible_ids;
  ELSE
    v_invalid_ids := ARRAY[]::uuid[];
    SELECT ARRAY(
      SELECT c.id
      FROM public.customers c
      WHERE c.is_active = true
        AND c.deleted_at IS NULL
      ORDER BY LOWER(c.name) ASC, c.customer_code ASC
    ) INTO v_eligible_ids;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(c.*) ORDER BY LOWER(c.name) ASC, c.customer_code ASC), '[]'::jsonb)
  INTO v_customers
  FROM public.customers c
  WHERE c.id = ANY(COALESCE(v_eligible_ids, ARRAY[]::uuid[]));

  SELECT COALESCE(jsonb_agg(to_jsonb(d.*) ORDER BY d.uploaded_at DESC), '[]'::jsonb)
  INTO v_documents
  FROM public.customer_documents d
  WHERE d.customer_id = ANY(COALESCE(v_eligible_ids, ARRAY[]::uuid[]));

  -- Record export request without logging sensitive document contents
  INSERT INTO public.audit_logs (
    user_id, action, entity_type, entity_id, metadata, created_at
  ) VALUES (
    v_actor_id,
    'CUSTOMER_PROOF_EXPORT_PREPARED',
    'customers',
    NULL,
    jsonb_build_object(
      'mode', CASE WHEN p_customer_ids IS NULL THEN 'all_active' ELSE 'selective' END,
      'requested_count', COALESCE(array_length(v_distinct_ids, 1), 0),
      'eligible_count', COALESCE(array_length(v_eligible_ids, 1), 0),
      'rejected_inactive_or_missing_count', COALESCE(array_length(v_invalid_ids, 1), 0)
    ),
    now()
  );

  RETURN jsonb_build_object(
    'customers', v_customers,
    'documents', v_documents,
    'eligible_count', COALESCE(array_length(v_eligible_ids, 1), 0),
    'invalid_or_inactive_ids', COALESCE(to_jsonb(v_invalid_ids), '[]'::jsonb)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prepare_customer_proof_export(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_customer_proof_export(uuid[]) TO authenticated, service_role;

COMMIT;
