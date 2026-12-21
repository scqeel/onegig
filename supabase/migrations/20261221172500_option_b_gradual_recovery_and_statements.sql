-- Migration: 20261221172500_option_b_gradual_recovery_and_statements.sql
-- Purpose:
--   1. Add 'recovery_deduction' to public.wallet_tx_type enum (outside BEGIN/COMMIT).
--   2. Add gradual recovery tracking columns to public.profiles (recovery_balance, recovery_initial_balance, recovery_rate).
--   3. Update get_wallet_balance() to deduct 'recovery_deduction' cleanly.
--   4. Update distribute_order_commissions() to automatically apply 20% recovery split on new delivered
--      order profits (80% immediately withdrawable, 20% pays down recovery_balance) & handle reversals cleanly.
--   5. Move all currently negative agent balances into recovery_balance (20% split) and credit an audited
--      'adjustment' row so every agent starts fresh at GHS 0.00 withdrawable wallet balance today.
--   6. Upgrade admin_get_commission_audit() and add get_agent_statement() RPC for downloadable proof statements.

ALTER TYPE public.wallet_tx_type ADD VALUE IF NOT EXISTS 'recovery_deduction';

BEGIN;

-- 1. Add gradual recovery columns to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS recovery_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recovery_initial_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recovery_rate NUMERIC(5,4) NOT NULL DEFAULT 0.20;

-- 2. Update get_wallet_balance to include recovery_deduction as a debit
CREATE OR REPLACE FUNCTION public.get_wallet_balance(_user_id UUID)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(
    CASE
      WHEN type::text IN ('earning','refund','adjustment','deposit','affiliate_commission') AND status::text = 'completed' THEN abs(amount)
      WHEN type::text IN ('withdrawal','purchase','activation_fee','recovery_deduction') AND status::text IN ('pending','completed') THEN -abs(amount)
      ELSE 0
    END
  ), 0)
  FROM public.wallet_transactions
  WHERE user_id = _user_id;
$$;

-- 3. Helper to apply gradual recovery deduction on a newly inserted order earning
CREATE OR REPLACE FUNCTION public.apply_gradual_recovery_for_earning(
  p_user_id UUID,
  p_order_id UUID,
  p_order_ref TEXT,
  p_gross_profit NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec_bal NUMERIC(12,2);
  v_rec_rate NUMERIC(5,4);
  v_deduct NUMERIC(12,2) := 0;
BEGIN
  IF p_user_id IS NULL OR COALESCE(p_gross_profit, 0) <= 0 THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(recovery_balance, 0), COALESCE(recovery_rate, 0.20)
    INTO v_rec_bal, v_rec_rate
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_rec_bal <= 0 OR v_rec_rate <= 0 THEN
    RETURN 0;
  END IF;

  v_deduct := LEAST(v_rec_bal, ROUND((ABS(p_gross_profit) * v_rec_rate)::numeric, 2));
  IF v_deduct <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.wallet_transactions (
    user_id, type, amount, status, related_order_id, description
  ) VALUES (
    p_user_id,
    'recovery_deduction',
    v_deduct,
    'completed',
    p_order_id,
    'Gradual recovery (' || ROUND(v_rec_rate * 100)::int || '%) from order ' || COALESCE(p_order_ref, p_order_id::text)
  );

  UPDATE public.profiles
  SET recovery_balance = GREATEST(0, ROUND((recovery_balance - v_deduct)::numeric, 2))
  WHERE id = p_user_id;

  RETURN v_deduct;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_gradual_recovery_for_earning(UUID, UUID, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_gradual_recovery_for_earning(UUID, UUID, TEXT, NUMERIC) TO service_role;

-- 4. Upgrade distribute_order_commissions() with 80/20 gradual recovery split & reversal handling
CREATE OR REPLACE FUNCTION public.distribute_order_commissions(p_order_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_agent_profile RECORD;
  v_parent_profile RECORD;
  v_grandparent_profile RECORD;
  v_order_ref TEXT;
  v_inserted_id UUID;
  v_recovery_deduct NUMERIC(12,2);
  v_net_profit NUMERIC(12,2);
  v_rev_rec RECORD;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- A. Auto-reverse earnings (and any linked gradual recovery deductions) if the order failed or was refunded
  IF v_order.status IN ('failed', 'refunded') THEN
    UPDATE public.wallet_transactions
    SET
      status = 'reversed',
      description = COALESCE(description, 'Order profit') || ' [REVERSED: Order ' || v_order.status || ']'
    WHERE related_order_id = v_order.id
      AND type = 'earning'
      AND status IN ('pending', 'completed');

    FOR v_rev_rec IN
      UPDATE public.wallet_transactions
      SET
        status = 'reversed',
        description = COALESCE(description, 'Gradual recovery') || ' [REVERSED: Order ' || v_order.status || ']'
      WHERE related_order_id = v_order.id
        AND type = 'recovery_deduction'
        AND status = 'completed'
      RETURNING user_id, ABS(amount) AS restored_amt
    LOOP
      UPDATE public.profiles
      SET recovery_balance = ROUND((COALESCE(recovery_balance, 0) + v_rev_rec.restored_amt)::numeric, 2)
      WHERE id = v_rev_rec.user_id;
    END LOOP;

    RETURN;
  END IF;

  -- B. Credit commissions ONLY when paid AND confirmed delivered
  IF v_order.payment_status <> 'paid' OR v_order.status <> 'delivered' THEN
    RETURN;
  END IF;

  IF v_order.agent_id IS NULL THEN
    RETURN;
  END IF;

  v_order_ref := COALESCE(v_order.reference, v_order.payment_reference, v_order.id::text);

  -- C. Tier 1: Direct Agent Profit
  SELECT * INTO v_agent_profile FROM public.agent_profiles WHERE id = v_order.agent_id;
  IF FOUND AND v_agent_profile.user_id IS NOT NULL AND COALESCE(v_order.agent_profit, 0) > 0 THEN
    v_inserted_id := NULL;
    INSERT INTO public.wallet_transactions (
      user_id, type, amount, status, related_order_id, description
    ) VALUES (
      v_agent_profile.user_id,
      'earning',
      ABS(v_order.agent_profit),
      'completed',
      v_order.id,
      'Profit from order ' || v_order_ref
    )
    ON CONFLICT (related_order_id, user_id, type)
      WHERE related_order_id IS NOT NULL AND type = 'earning' AND status IN ('pending', 'completed')
    DO NOTHING
    RETURNING id INTO v_inserted_id;

    IF v_inserted_id IS NOT NULL THEN
      v_recovery_deduct := public.apply_gradual_recovery_for_earning(
        v_agent_profile.user_id, v_order.id, v_order_ref, ABS(v_order.agent_profit)
      );
      v_net_profit := ROUND((ABS(v_order.agent_profit) - v_recovery_deduct)::numeric, 2);

      INSERT INTO public.app_notifications (
        title, message, type, sound_name, target_user_id, is_global
      ) VALUES (
        'New Store Sale! 🎉',
        CASE
          WHEN v_recovery_deduct > 0 THEN
            'You earned GHS ' || TO_CHAR(ABS(v_order.agent_profit), 'FM999,990.00') || ' (GHS ' || TO_CHAR(v_net_profit, 'FM999,990.00') || ' added to wallet · GHS ' || TO_CHAR(v_recovery_deduct, 'FM999,990.00') || ' toward balance recovery).'
          ELSE
            'You earned GHS ' || TO_CHAR(ABS(v_order.agent_profit), 'FM999,990.00') || ' profit from a delivered sale to ' || COALESCE(v_order.recipient_phone, 'customer') || '.'
        END,
        'success',
        'paystack',
        v_agent_profile.user_id,
        false
      );
    END IF;
  END IF;

  -- D. Tier 2: Parent Agent Override Profit
  IF COALESCE(v_order.parent_agent_profit, 0) > 0 THEN
    SELECT * INTO v_parent_profile
    FROM public.agent_profiles
    WHERE id = COALESCE(v_order.parent_agent_id, v_agent_profile.parent_agent_id);

    IF FOUND AND v_parent_profile.user_id IS NOT NULL THEN
      v_inserted_id := NULL;
      INSERT INTO public.wallet_transactions (
        user_id, type, amount, status, related_order_id, description
      ) VALUES (
        v_parent_profile.user_id,
        'earning',
        ABS(v_order.parent_agent_profit),
        'completed',
        v_order.id,
        'Network override profit from ' || COALESCE(v_agent_profile.store_name, 'sub-agent') || ' (Order ' || v_order_ref || ')'
      )
      ON CONFLICT (related_order_id, user_id, type)
        WHERE related_order_id IS NOT NULL AND type = 'earning' AND status IN ('pending', 'completed')
      DO NOTHING
      RETURNING id INTO v_inserted_id;

      IF v_inserted_id IS NOT NULL THEN
        v_recovery_deduct := public.apply_gradual_recovery_for_earning(
          v_parent_profile.user_id, v_order.id, v_order_ref, ABS(v_order.parent_agent_profit)
        );
        v_net_profit := ROUND((ABS(v_order.parent_agent_profit) - v_recovery_deduct)::numeric, 2);

        INSERT INTO public.app_notifications (
          title, message, type, sound_name, target_user_id, is_global
        ) VALUES (
          'Sub-Agent Commission! 🚀',
          CASE
            WHEN v_recovery_deduct > 0 THEN
              'You earned GHS ' || TO_CHAR(ABS(v_order.parent_agent_profit), 'FM999,990.00') || ' override (GHS ' || TO_CHAR(v_net_profit, 'FM999,990.00') || ' to wallet · GHS ' || TO_CHAR(v_recovery_deduct, 'FM999,990.00') || ' recovery).'
            ELSE
              'You earned GHS ' || TO_CHAR(ABS(v_order.parent_agent_profit), 'FM999,990.00') || ' override profit from ' || COALESCE(v_agent_profile.store_name, 'your sub-agent') || '.'
          END,
          'success',
          'paystack',
          v_parent_profile.user_id,
          false
        );
      END IF;
    END IF;
  END IF;

  -- E. Tier 3: Grandparent Agent Recruiter Profit
  IF COALESCE(v_order.grandparent_agent_profit, 0) > 0 THEN
    SELECT * INTO v_grandparent_profile
    FROM public.agent_profiles
    WHERE id = COALESCE(v_order.grandparent_agent_id, v_parent_profile.parent_agent_id);

    IF FOUND AND v_grandparent_profile.user_id IS NOT NULL THEN
      v_inserted_id := NULL;
      INSERT INTO public.wallet_transactions (
        user_id, type, amount, status, related_order_id, description
      ) VALUES (
        v_grandparent_profile.user_id,
        'earning',
        ABS(v_order.grandparent_agent_profit),
        'completed',
        v_order.id,
        'Downline recruiter profit from Order ' || v_order_ref
      )
      ON CONFLICT (related_order_id, user_id, type)
        WHERE related_order_id IS NOT NULL AND type = 'earning' AND status IN ('pending', 'completed')
      DO NOTHING
      RETURNING id INTO v_inserted_id;

      IF v_inserted_id IS NOT NULL THEN
        v_recovery_deduct := public.apply_gradual_recovery_for_earning(
          v_grandparent_profile.user_id, v_order.id, v_order_ref, ABS(v_order.grandparent_agent_profit)
        );
        v_net_profit := ROUND((ABS(v_order.grandparent_agent_profit) - v_recovery_deduct)::numeric, 2);

        INSERT INTO public.app_notifications (
          title, message, type, sound_name, target_user_id, is_global
        ) VALUES (
          'Downline Recruiter Earning! 🌟',
          CASE
            WHEN v_recovery_deduct > 0 THEN
              'You earned GHS ' || TO_CHAR(ABS(v_order.grandparent_agent_profit), 'FM999,990.00') || ' recruiter profit (GHS ' || TO_CHAR(v_net_profit, 'FM999,990.00') || ' to wallet · GHS ' || TO_CHAR(v_recovery_deduct, 'FM999,990.00') || ' recovery).'
            ELSE
              'You earned GHS ' || TO_CHAR(ABS(v_order.grandparent_agent_profit), 'FM999,990.00') || ' recruiter profit from a delivered downline sale.'
          END,
          'success',
          'paystack',
          v_grandparent_profile.user_id,
          false
        );
      END IF;
    END IF;
  END IF;
END;
$$;

-- 5. Migrate all currently negative agent balances onto Option B (reset wallet to GHS 0.00, 20% gradual recovery)
DO $$
DECLARE
  v_rec RECORD;
  v_neg_abs NUMERIC(12,2);
  v_migrated_count INTEGER := 0;
  v_migrated_total NUMERIC(12,2) := 0;
BEGIN
  FOR v_rec IN
    SELECT p.id, p.full_name, public.get_wallet_balance(p.id) AS bal
    FROM public.profiles p
    WHERE public.get_wallet_balance(p.id) < -0.009
    FOR UPDATE
  LOOP
    v_neg_abs := ROUND(ABS(v_rec.bal)::numeric, 2);

    UPDATE public.profiles
    SET
      recovery_balance = ROUND((COALESCE(recovery_balance, 0) + v_neg_abs)::numeric, 2),
      recovery_initial_balance = ROUND((COALESCE(recovery_initial_balance, 0) + v_neg_abs)::numeric, 2),
      recovery_rate = 0.20
    WHERE id = v_rec.id;

    INSERT INTO public.wallet_transactions (
      user_id, type, amount, status, description
    ) VALUES (
      v_rec.id,
      'adjustment',
      v_neg_abs,
      'completed',
      'Option B Gradual Recovery Plan: wallet reset to GHS 0.00 (GHS ' || TO_CHAR(v_neg_abs, 'FM999,990.00') || ' moved to 20% gradual recovery)'
    );

    INSERT INTO public.app_notifications (
      title, message, type, target_user_id, is_global
    ) VALUES (
      'Wallet Reset to GHS 0.00 — Gradual Recovery Plan',
      'Your withdrawable wallet has been reset to GHS 0.00 so you can earn immediately. Your GHS ' || TO_CHAR(v_neg_abs, 'FM999,990.00') || ' reconciliation balance will be recovered gradually at 20% per delivered sale (you keep 80% withdrawable right away).',
      'info',
      v_rec.id,
      false
    );

    UPDATE public.profiles
    SET wallet_balance = public.get_wallet_balance(id)
    WHERE id = v_rec.id;

    v_migrated_count := v_migrated_count + 1;
    v_migrated_total := v_migrated_total + v_neg_abs;
  END LOOP;

  IF v_migrated_count > 0 THEN
    INSERT INTO public.admin_audit_logs (
      admin_name, action, entity_type, summary, metadata
    ) VALUES (
      'System Migration',
      'option_b_recovery_enrollment',
      'wallet_recovery',
      'Enrolled ' || v_migrated_count || ' agent(s) into Option B (20% gradual recovery), resetting wallets to GHS 0.00 (total moved: GHS ' || TO_CHAR(v_migrated_total, 'FM999,990.00') || ').',
      jsonb_build_object('enrolled_count', v_migrated_count, 'total_recovery_ghs', v_migrated_total, 'recovery_rate', 0.20)
    );
  END IF;
END $$;

-- 6. Upgrade admin_get_commission_audit() to include gradual recovery telemetry
CREATE OR REPLACE FUNCTION public.admin_get_commission_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary JSONB;
  v_agents JSONB;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  WITH delivered_expected AS (
    SELECT ap.user_id, SUM(COALESCE(o.agent_profit, 0)) AS expected_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'delivered'
    GROUP BY ap.user_id
    UNION ALL
    SELECT ap.user_id, SUM(COALESCE(o.parent_agent_profit, 0)) AS expected_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.parent_agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'delivered'
    GROUP BY ap.user_id
    UNION ALL
    SELECT ap.user_id, SUM(COALESCE(o.grandparent_agent_profit, 0)) AS expected_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.grandparent_agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'delivered'
    GROUP BY ap.user_id
  ),
  expected_by_user AS (
    SELECT user_id, ROUND(SUM(expected_profit)::numeric, 2) AS expected_delivered_profit
    FROM delivered_expected
    GROUP BY user_id
  ),
  pending_by_user AS (
    SELECT ap.user_id, ROUND(SUM(COALESCE(o.agent_profit, 0))::numeric, 2) AS pending_processing_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'processing'
    GROUP BY ap.user_id
  ),
  wallet_by_user AS (
    SELECT
      user_id,
      ROUND(COALESCE(SUM(CASE WHEN type = 'earning' AND status = 'completed' AND related_order_id IS NOT NULL THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS credited_order_earnings,
      ROUND(COALESCE(SUM(CASE WHEN type = 'earning' AND status = 'reversed' AND related_order_id IS NOT NULL THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS reversed_order_earnings,
      COUNT(*) FILTER (WHERE type = 'earning' AND status = 'reversed' AND description LIKE '%Duplicate order profit credit%') AS reversed_duplicate_count,
      ROUND(COALESCE(SUM(CASE WHEN type = 'withdrawal' AND status IN ('pending', 'completed') THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS total_withdrawn,
      ROUND(COALESCE(SUM(CASE WHEN type = 'deposit' AND status = 'completed' THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS total_deposits,
      ROUND(COALESCE(SUM(CASE WHEN type = 'recovery_deduction' AND status = 'completed' THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS total_recovered_ghs
    FROM public.wallet_transactions
    GROUP BY user_id
  ),
  active_dups AS (
    SELECT COUNT(*) AS dup_groups
    FROM (
      SELECT related_order_id, user_id
      FROM public.wallet_transactions
      WHERE type = 'earning' AND status IN ('pending', 'completed') AND related_order_id IS NOT NULL
      GROUP BY related_order_id, user_id
      HAVING COUNT(*) > 1
    ) x
  ),
  agent_rows AS (
    SELECT
      ap.id AS agent_id,
      ap.user_id,
      COALESCE(ap.store_name, p.full_name, p.email, 'Agent') AS store_name,
      COALESCE(p.full_name, '') AS full_name,
      COALESCE(p.phone, '') AS phone,
      COALESCE(e.expected_delivered_profit, 0) AS expected_delivered_profit,
      COALESCE(pend.pending_processing_profit, 0) AS pending_processing_profit,
      COALESCE(w.credited_order_earnings, 0) AS credited_order_earnings,
      ROUND((COALESCE(w.credited_order_earnings, 0) - COALESCE(e.expected_delivered_profit, 0))::numeric, 2) AS variance_ghs,
      COALESCE(w.reversed_order_earnings, 0) AS reversed_order_earnings,
      COALESCE(w.reversed_duplicate_count, 0) AS reversed_duplicate_count,
      COALESCE(w.total_deposits, 0) AS total_deposits,
      COALESCE(w.total_withdrawn, 0) AS total_withdrawn,
      ROUND(COALESCE(public.get_wallet_balance(ap.user_id), 0)::numeric, 2) AS current_balance,
      ROUND(COALESCE(p.recovery_balance, 0)::numeric, 2) AS recovery_balance,
      ROUND(COALESCE(p.recovery_initial_balance, 0)::numeric, 2) AS recovery_initial_balance,
      COALESCE(p.recovery_rate, 0.20) AS recovery_rate,
      COALESCE(w.total_recovered_ghs, 0) AS total_recovered_ghs
    FROM public.agent_profiles ap
    LEFT JOIN public.profiles p ON p.id = ap.user_id
    LEFT JOIN expected_by_user e ON e.user_id = ap.user_id
    LEFT JOIN pending_by_user pend ON pend.user_id = ap.user_id
    LEFT JOIN wallet_by_user w ON w.user_id = ap.user_id
    WHERE ap.user_id IS NOT NULL
  )
  SELECT
    jsonb_build_object(
      'active_duplicate_groups', (SELECT dup_groups FROM active_dups),
      'total_expected_delivered_profit', COALESCE((SELECT ROUND(SUM(expected_delivered_profit)::numeric, 2) FROM agent_rows), 0),
      'total_credited_order_earnings', COALESCE((SELECT ROUND(SUM(credited_order_earnings)::numeric, 2) FROM agent_rows), 0),
      'total_variance_ghs', COALESCE((SELECT ROUND(SUM(variance_ghs)::numeric, 2) FROM agent_rows), 0),
      'total_reversed_order_earnings', COALESCE((SELECT ROUND(SUM(reversed_order_earnings)::numeric, 2) FROM agent_rows), 0),
      'total_reversed_duplicate_rows', COALESCE((SELECT SUM(reversed_duplicate_count) FROM agent_rows), 0),
      'negative_balance_agents', COALESCE((SELECT COUNT(*) FROM agent_rows WHERE current_balance < 0), 0),
      'agents_on_recovery_plan', COALESCE((SELECT COUNT(*) FROM agent_rows WHERE recovery_balance > 0), 0),
      'total_recovery_balance_ghs', COALESCE((SELECT ROUND(SUM(recovery_balance)::numeric, 2) FROM agent_rows), 0),
      'total_agents_audited', COALESCE((SELECT COUNT(*) FROM agent_rows), 0)
    ),
    COALESCE((
      SELECT jsonb_agg(r ORDER BY r.recovery_balance DESC, ABS(r.variance_ghs) DESC, r.current_balance ASC, r.reversed_order_earnings DESC)
      FROM agent_rows r
    ), '[]'::jsonb)
  INTO v_summary, v_agents;

  RETURN jsonb_build_object('summary', v_summary, 'agents', v_agents);
END;
$$;

-- 7. Transparent Agent Statement of Account RPC (callable by agent for self, or Admin for any agent)
CREATE OR REPLACE FUNCTION public.get_agent_statement(p_target_user_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_uid UUID;
  v_is_admin BOOLEAN;
  v_profile JSONB;
  v_summary JSONB;
  v_dups JSONB;
  v_withdrawals JSONB;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_is_admin := public.has_role(v_caller, 'admin');
  v_uid := COALESCE(p_target_user_id, v_caller);

  IF v_uid <> v_caller AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'user_id', p.id,
    'full_name', COALESCE(p.full_name, p.email, 'Agent'),
    'store_name', COALESCE(ap.store_name, p.full_name, 'Agent Store'),
    'phone', COALESCE(p.phone, ''),
    'current_balance', ROUND(COALESCE(public.get_wallet_balance(p.id), 0)::numeric, 2),
    'recovery_balance', ROUND(COALESCE(p.recovery_balance, 0)::numeric, 2),
    'recovery_initial_balance', ROUND(COALESCE(p.recovery_initial_balance, 0)::numeric, 2),
    'recovery_rate', COALESCE(p.recovery_rate, 0.20)
  )
  INTO v_profile
  FROM public.profiles p
  LEFT JOIN public.agent_profiles ap ON ap.user_id = p.id
  WHERE p.id = v_uid;

  SELECT jsonb_build_object(
    'valid_earning_count', COUNT(*) FILTER (WHERE type = 'earning' AND status = 'completed'),
    'true_earned_ghs', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'earning' AND status = 'completed'), 0)::numeric, 2),
    'duplicate_rows_removed', COUNT(*) FILTER (WHERE type = 'earning' AND status = 'reversed' AND description LIKE '%Duplicate order profit credit%'),
    'duplicate_ghs_removed', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'earning' AND status = 'reversed' AND description LIKE '%Duplicate order profit credit%'), 0)::numeric, 2),
    'failed_rows_removed', COUNT(*) FILTER (WHERE type = 'earning' AND status = 'reversed' AND description LIKE '%[REVERSED: Order %'),
    'failed_ghs_removed', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'earning' AND status = 'reversed' AND description LIKE '%[REVERSED: Order %'), 0)::numeric, 2),
    'total_deposits_ghs', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'deposit' AND status = 'completed'), 0)::numeric, 2),
    'total_wallet_purchases_ghs', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'purchase' AND status IN ('pending', 'completed')), 0)::numeric, 2),
    'total_withdrawals_ghs', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'withdrawal' AND status IN ('pending', 'completed')), 0)::numeric, 2),
    'total_recovered_ghs', ROUND(COALESCE(SUM(ABS(amount)) FILTER (WHERE type = 'recovery_deduction' AND status = 'completed'), 0)::numeric, 2)
  )
  INTO v_summary
  FROM public.wallet_transactions
  WHERE user_id = v_uid;

  SELECT COALESCE(jsonb_agg(row_to_json(d) ORDER BY d.order_date DESC), '[]'::jsonb)
  INTO v_dups
  FROM (
    SELECT
      COALESCE(o.reference, o.payment_reference, wt.related_order_id::text) AS order_ref,
      MIN(wt.created_at) AS order_date,
      COALESCE(o.recipient_phone, '') AS recipient_phone,
      COUNT(*)::int AS total_credits_posted,
      COUNT(*) FILTER (WHERE wt.status = 'completed')::int AS credits_kept,
      COUNT(*) FILTER (WHERE wt.status = 'reversed')::int AS duplicates_removed,
      ROUND(COALESCE(SUM(ABS(wt.amount)) FILTER (WHERE wt.status = 'completed'), 0)::numeric, 2) AS kept_ghs,
      ROUND(COALESCE(SUM(ABS(wt.amount)) FILTER (WHERE wt.status = 'reversed'), 0)::numeric, 2) AS removed_ghs
    FROM public.wallet_transactions wt
    LEFT JOIN public.orders o ON o.id = wt.related_order_id
    WHERE wt.user_id = v_uid
      AND wt.type = 'earning'
      AND wt.related_order_id IS NOT NULL
    GROUP BY wt.related_order_id, o.reference, o.payment_reference, o.recipient_phone
    HAVING COUNT(*) FILTER (WHERE wt.status = 'reversed') > 0
  ) d;

  SELECT COALESCE(jsonb_agg(row_to_json(w) ORDER BY w.created_at DESC), '[]'::jsonb)
  INTO v_withdrawals
  FROM (
    SELECT
      created_at,
      ROUND(amount::numeric, 2) AS amount,
      momo_network,
      momo_number,
      status::text AS status,
      COALESCE(admin_note, '') AS admin_note
    FROM public.withdrawals
    WHERE user_id = v_uid
  ) w;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'profile', COALESCE(v_profile, '{}'::jsonb),
    'summary', COALESCE(v_summary, '{}'::jsonb),
    'duplicate_orders', v_dups,
    'withdrawals', v_withdrawals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_agent_statement(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_agent_statement(UUID) TO authenticated, service_role;

-- 8. Ensure admin_process_withdrawal() uses exact app_notifications schema (target_user_id, is_global)
CREATE OR REPLACE FUNCTION public.admin_process_withdrawal(
  p_withdrawal_id UUID,
  p_action TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS public.withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_w public.withdrawals;
  v_target_w_status public.withdrawal_status;
  v_target_tx_status public.wallet_tx_status;
  v_clean_note TEXT;
  v_updated_tx_count INTEGER := 0;
  v_fallback_tx_id UUID;
  v_notif_title TEXT;
  v_notif_message TEXT;
  v_notif_type TEXT;
BEGIN
  IF p_action NOT IN ('approve', 'mark_paid', 'reject', 'reverse') THEN
    RAISE EXCEPTION 'Invalid withdrawal action: %', p_action;
  END IF;

  SELECT * INTO v_w
  FROM public.withdrawals
  WHERE id = p_withdrawal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal not found';
  END IF;

  IF p_action = 'approve' THEN
    IF v_w.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending withdrawals can be approved (current status: %)', v_w.status;
    END IF;
    v_target_w_status := 'approved';
    v_target_tx_status := 'pending';
  ELSIF p_action = 'mark_paid' THEN
    IF v_w.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'Only pending or approved withdrawals can be marked paid (current status: %)', v_w.status;
    END IF;
    v_target_w_status := 'paid';
    v_target_tx_status := 'completed';
  ELSIF p_action = 'reject' THEN
    IF v_w.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'Only pending or approved withdrawals can be rejected (current status: %)', v_w.status;
    END IF;
    v_target_w_status := 'rejected';
    v_target_tx_status := 'reversed';
  ELSIF p_action = 'reverse' THEN
    IF v_w.status = 'paid' THEN
      RAISE EXCEPTION 'Already-paid withdrawals are final and remain deducted from the agent wallet';
    END IF;
    IF v_w.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'Only pending or approved withdrawals can be reversed (current status: %)', v_w.status;
    END IF;
    v_target_w_status := 'reversed';
    v_target_tx_status := 'reversed';
  END IF;

  v_clean_note := NULLIF(btrim(COALESCE(p_note, '')), '');

  UPDATE public.withdrawals
  SET
    status = v_target_w_status,
    admin_note = COALESCE(v_clean_note, CASE WHEN p_action IN ('reject', 'reverse') THEN CASE WHEN p_action = 'reject' THEN 'Rejected by Admin' ELSE 'Reversed by Admin' END ELSE admin_note END),
    processed_at = CASE WHEN p_action IN ('mark_paid', 'reject', 'reverse') THEN now() ELSE processed_at END,
    updated_at = now()
  WHERE id = p_withdrawal_id
  RETURNING * INTO v_w;

  UPDATE public.wallet_transactions
  SET
    status = v_target_tx_status,
    description = CASE
      WHEN p_action = 'reject' THEN COALESCE(description, 'Withdrawal') || ' [REJECTED' || COALESCE(': ' || v_clean_note, '') || ']'
      WHEN p_action = 'reverse' THEN COALESCE(description, 'Withdrawal') || ' [REVERSED' || COALESCE(': ' || v_clean_note, '') || ']'
      ELSE description
    END
  WHERE related_withdrawal_id = v_w.id
    AND type = 'withdrawal';

  GET DIAGNOSTICS v_updated_tx_count = ROW_COUNT;

  IF v_updated_tx_count = 0 THEN
    SELECT id INTO v_fallback_tx_id
    FROM public.wallet_transactions
    WHERE user_id = v_w.user_id
      AND type = 'withdrawal'
      AND related_withdrawal_id IS NULL
      AND ABS(amount) = ABS(v_w.amount)
      AND status IN ('pending', 'completed')
    ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - v_w.created_at))) ASC
    LIMIT 1;

    IF v_fallback_tx_id IS NOT NULL THEN
      UPDATE public.wallet_transactions
      SET
        related_withdrawal_id = v_w.id,
        status = v_target_tx_status,
        description = CASE
          WHEN p_action = 'reject' THEN COALESCE(description, 'Withdrawal') || ' [REJECTED' || COALESCE(': ' || v_clean_note, '') || ']'
          WHEN p_action = 'reverse' THEN COALESCE(description, 'Withdrawal') || ' [REVERSED' || COALESCE(': ' || v_clean_note, '') || ']'
          ELSE description
        END
      WHERE id = v_fallback_tx_id;
    END IF;
  END IF;

  IF p_action = 'mark_paid' THEN
    v_notif_title := 'Withdrawal Paid! 💸';
    v_notif_message := 'Your withdrawal of GHS ' || to_char(v_w.amount, 'FM999999990.00') || ' to ' || v_w.momo_network || ' ' || v_w.momo_number || ' has been paid.';
    v_notif_type := 'success';
  ELSIF p_action = 'reject' THEN
    v_notif_title := 'Withdrawal Rejected';
    v_notif_message := 'Your withdrawal request of GHS ' || to_char(v_w.amount, 'FM999999990.00') || ' was rejected and the funds have been returned to your wallet.' || COALESCE(' Reason: ' || v_clean_note, '');
    v_notif_type := 'warning';
  ELSIF p_action = 'reverse' THEN
    v_notif_title := 'Withdrawal Reversed';
    v_notif_message := 'Your withdrawal of GHS ' || to_char(v_w.amount, 'FM999999990.00') || ' was reversed and returned to your wallet.' || COALESCE(' Note: ' || v_clean_note, '');
    v_notif_type := 'info';
  END IF;

  IF v_notif_title IS NOT NULL THEN
    INSERT INTO public.app_notifications (target_user_id, title, message, type, is_global)
    VALUES (v_w.user_id, v_notif_title, v_notif_message, v_notif_type, false);
  END IF;

  UPDATE public.profiles
  SET wallet_balance = public.get_wallet_balance(id)
  WHERE id = v_w.user_id;

  RETURN v_w;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) TO service_role;

COMMIT;
