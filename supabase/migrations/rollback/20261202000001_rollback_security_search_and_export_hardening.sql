-- Rollback Script for 20261202000001_v2_security_search_and_export_hardening.sql
-- Non-destructive: removes V2 helper RPCs, indexes, and rate-limit log table while preserving all production data.
-- IMPORTANT: Take a database snapshot before executing any rollback.

BEGIN;

DROP FUNCTION IF EXISTS public.prepare_customer_proof_export(uuid[]);
DROP FUNCTION IF EXISTS public.search_customers_for_sale(text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.check_rate_limit(text, integer, integer);

DROP INDEX IF EXISTS public.idx_customers_trgm_city;
DROP INDEX IF EXISTS public.idx_customers_trgm_street;
DROP INDEX IF EXISTS public.idx_customers_trgm_area1;
DROP INDEX IF EXISTS public.idx_customers_trgm_company;
DROP INDEX IF EXISTS public.idx_customers_trgm_phone;
DROP INDEX IF EXISTS public.idx_customers_trgm_code;
DROP INDEX IF EXISTS public.idx_customers_trgm_name;

DROP POLICY IF EXISTS "No direct access to rate_limit_events" ON public.rate_limit_events;
DROP INDEX IF EXISTS public.idx_rate_limit_events_lookup;
DROP TABLE IF EXISTS public.rate_limit_events;

DROP POLICY IF EXISTS "Admin Storage Access expense-receipts" ON storage.objects;
DROP POLICY IF EXISTS "Admin Storage Access supplier-bills" ON storage.objects;
-- Storage buckets ('supplier-bills', 'expense-receipts') are intentionally NOT dropped to preserve uploaded files.

DROP POLICY IF EXISTS "Admin insert audit_logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admin select audit_logs" ON public.audit_logs;

COMMIT;
