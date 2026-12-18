-- ==============================================================================
-- SRI SS GAS AGENCY V2.0 — CONDITIONAL DATABASE-LEVEL MFA (AAL2) ENFORCEMENT
-- Strengthens public.is_admin() so that whenever an administrator has enrolled
-- at least one verified MFA factor (auth.mfa_factors.status = 'verified'), ALL
-- PostgreSQL RLS policies, Storage object policies, and SECURITY DEFINER RPCs
-- require a verified AAL2 JWT (auth.jwt()->>'aal' = 'aal2').
-- Administrators with zero verified MFA factors retain normal AAL1 access so
-- existing owners are never accidentally locked out before enrollment.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_uid uuid;
  v_is_admin boolean := false;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  -- 1. Primary authorization check via active admin_users table
  IF EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE user_id = v_uid AND is_active = true
  ) THEN
    v_is_admin := true;
  -- 2. Backwards-compatibility fallback for legacy single admin_config table
  ELSIF EXISTS (
    SELECT 1 FROM public.admin_config
    WHERE admin_user_id = v_uid
  ) THEN
    v_is_admin := true;
  END IF;

  IF NOT v_is_admin THEN
    RETURN FALSE;
  END IF;

  -- 3. Conditional AAL2 database boundary enforcement:
  -- Prevents using an AAL1 password-only token against REST/RPC/Storage once MFA is verified.
  IF EXISTS (
    SELECT 1 FROM auth.mfa_factors
    WHERE user_id = v_uid AND status = 'verified'
  ) THEN
    IF COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
      RETURN FALSE;
    END IF;
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

COMMIT;
