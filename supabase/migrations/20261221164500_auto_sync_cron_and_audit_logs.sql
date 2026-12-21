-- Migration: 20261221164500_auto_sync_cron_and_audit_logs.sql
-- Purpose:
--   1. Create persistent public.admin_audit_logs table for audited admin actions (withdrawals, syncs, etc.).
--   2. Enable pg_cron + pg_net and schedule an automated 10-minute background sync for stuck
--      paid+processing orders so legitimate agent commissions unlock automatically on delivery.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

BEGIN;

-- 1. Persistent Admin Audit Logs table
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_entity
  ON public.admin_audit_logs (entity_type, entity_id);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins view audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins view audit logs"
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- 2. Seed internal cron secret in app_settings (idempotent, never exposed to client)
INSERT INTO public.app_settings (key, value)
VALUES (
  'internal_cron_secret',
  to_jsonb(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
)
ON CONFLICT (key) DO NOTHING;

-- 3. Helper invoked by pg_cron to call admin-provider-action (batch_sync_processing)
CREATE OR REPLACE FUNCTION public.invoke_processing_orders_sync()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret TEXT;
  v_req_id BIGINT;
BEGIN
  SELECT trim(both '"' from value::text)
    INTO v_secret
  FROM public.app_settings
  WHERE key = 'internal_cron_secret'
  LIMIT 1;

  IF v_secret IS NULL OR length(v_secret) < 16 THEN
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := 'https://huvuogyvgeoqiqltbgcw.supabase.co/functions/v1/admin-provider-action',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object(
      'action', 'batch_sync_processing',
      'limit', 25,
      'lookback_days', 14
    ),
    timeout_milliseconds := 25000
  ) INTO v_req_id;

  RETURN v_req_id;
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_processing_orders_sync() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invoke_processing_orders_sync() TO service_role;

-- 4. Schedule pg_cron job every 10 minutes (idempotent re-schedule)
DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname = 'onegig-sync-processing-orders'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'onegig-sync-processing-orders',
    '*/10 * * * *',
    $cron$SELECT public.invoke_processing_orders_sync();$cron$
  );
END $$;

COMMIT;
