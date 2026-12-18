-- Rollback Script for 20261209000002_v2_inventory_cutover_reconciliation.sql
-- Removes cutover reconciliation RPC while preserving any audit_logs and ledger adjustments.

BEGIN;

DROP FUNCTION IF EXISTS public.reconcile_inventory_cutover_v2(date, jsonb, text, text);

COMMIT;
