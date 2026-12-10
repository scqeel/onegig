-- MTN Instant pricing (DataHub costs and markups) is business data: keep it out of the
-- public settings policy. Admins still read and write it through "Admins manage settings".
DROP POLICY IF EXISTS "Public view settings" ON public.app_settings;
CREATE POLICY "Public view settings" ON public.app_settings
  FOR SELECT
  TO anon, authenticated
  USING (
    key NOT IN (
      'data_providers',
      'txtconnect_api_key',
      'theteller_api_key',
      'theteller_api_user',
      'paystack_secret_key',
      'developer_api_key',
      'mtn_instant_pricing'
    )
    AND key NOT LIKE 'crm_agent_%'
  );

NOTIFY pgrst, 'reload schema';
