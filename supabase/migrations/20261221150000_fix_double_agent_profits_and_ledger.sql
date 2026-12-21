-- Migration: 20261221150000_fix_double_agent_profits_and_ledger.sql
-- Purpose:
--   1. Make duplicate order profit credits mathematically impossible via a partial unique index.
--   2. Centralize 3-tier (direct, parent, grandparent) commission distribution in PostgreSQL,
--      crediting ONLY on payment_status = 'paid' AND status = 'delivered' (never 'processing'),
--      and automatically reversing earnings if an order fails or is refunded.
--   3. Audit-safely reverse existing duplicate earning rows & failed/refunded order earnings
--      (preserving full ledger history with status = 'reversed') and resync wallet balances.
--   4. Provide admin_get_commission_audit() RPC for the Admin Commission Audit & Withdrawals Safety UI.

BEGIN;

-- 1. Persist 3rd-tier (grandparent) commission fields on orders for complete single-source-of-truth ledger
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS grandparent_agent_id UUID REFERENCES public.agent_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS grandparent_agent_profit NUMERIC(10,2) NOT NULL DEFAULT 0;

-- 2. Audit-safely reverse historical duplicate order earnings (keep earliest row #1, mark extra rows 'reversed')
WITH ranked_earnings AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY related_order_id, user_id, type
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.wallet_transactions
  WHERE related_order_id IS NOT NULL
    AND type = 'earning'
    AND status IN ('pending', 'completed')
)
UPDATE public.wallet_transactions wt
SET
  status = 'reversed',
  description = COALESCE(wt.description, 'Order profit') || ' [REVERSED: Duplicate order profit credit]'
FROM ranked_earnings r
WHERE wt.id = r.id
  AND r.rn > 1;

-- 3. Audit-safely reverse order earnings that leaked onto failed or refunded orders
UPDATE public.wallet_transactions wt
SET
  status = 'reversed',
  description = COALESCE(wt.description, 'Order profit') || ' [REVERSED: Order ' || o.status || ']'
FROM public.orders o
WHERE wt.related_order_id = o.id
  AND wt.type = 'earning'
  AND wt.status IN ('pending', 'completed')
  AND o.status IN ('failed', 'refunded');

-- 4. Hard database-level uniqueness guard: at most ONE active earning per (order, user)
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_tx_order_earning
  ON public.wallet_transactions (related_order_id, user_id, type)
  WHERE related_order_id IS NOT NULL
    AND type = 'earning'
    AND status IN ('pending', 'completed');

-- 5. Keep get_wallet_balance defensive & consistent (ignores 'reversed' / 'failed' rows)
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
      WHEN type::text IN ('withdrawal','purchase','activation_fee') AND status::text IN ('pending','completed') THEN -abs(amount)
      ELSE 0
    END
  ), 0)
  FROM public.wallet_transactions
  WHERE user_id = _user_id;
$$;

-- 6. Single-Source-of-Truth Atomic Commission Distributor & Auto-Reversal Engine
DROP FUNCTION IF EXISTS public.distribute_order_commissions(UUID);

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
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- A. Auto-reverse any previously credited earnings if the order failed or was refunded
  IF v_order.status IN ('failed', 'refunded') THEN
    UPDATE public.wallet_transactions
    SET
      status = 'reversed',
      description = COALESCE(description, 'Order profit') || ' [REVERSED: Order ' || v_order.status || ']'
    WHERE related_order_id = v_order.id
      AND type = 'earning'
      AND status IN ('pending', 'completed');
    RETURN;
  END IF;

  -- B. Credit commissions ONLY when paid AND confirmed delivered (never on 'processing')
  IF v_order.payment_status <> 'paid' OR v_order.status <> 'delivered' THEN
    RETURN;
  END IF;

  IF v_order.agent_id IS NULL THEN
    RETURN;
  END IF;

  v_order_ref := COALESCE(v_order.reference, v_order.payment_reference, v_order.id::text);

  -- C. Tier 1: Direct Agent Profit (atomic ON CONFLICT DO NOTHING)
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
      INSERT INTO public.app_notifications (
        title, message, type, sound_name, target_user_id, is_global
      ) VALUES (
        'New Store Sale! 🎉',
        'You earned GHS ' || TO_CHAR(ABS(v_order.agent_profit), 'FM999,990.00') || ' profit from a delivered sale to ' || COALESCE(v_order.recipient_phone, 'customer') || '.',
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
        INSERT INTO public.app_notifications (
          title, message, type, sound_name, target_user_id, is_global
        ) VALUES (
          'Sub-Agent Commission! 🚀',
          'You earned GHS ' || TO_CHAR(ABS(v_order.parent_agent_profit), 'FM999,990.00') || ' override profit from ' || COALESCE(v_agent_profile.store_name, 'your sub-agent') || '.',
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
        INSERT INTO public.app_notifications (
          title, message, type, sound_name, target_user_id, is_global
        ) VALUES (
          'Downline Recruiter Earning! 🌟',
          'You earned GHS ' || TO_CHAR(ABS(v_order.grandparent_agent_profit), 'FM999,990.00') || ' recruiter profit from a delivered downline sale.',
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

-- 7. Trigger: invoke on delivered, failed, or refunded transitions
CREATE OR REPLACE FUNCTION public.fn_trigger_order_commissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.payment_status = 'paid' AND NEW.status = 'delivered')
     OR NEW.status IN ('failed', 'refunded') THEN
    PERFORM public.distribute_order_commissions(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_distribute_commissions ON public.orders;
CREATE TRIGGER trg_auto_distribute_commissions
AFTER INSERT OR UPDATE OF status, payment_status
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fn_trigger_order_commissions();

-- 8. Resync all profiles.wallet_balance cleanly from the deduplicated ledger
UPDATE public.profiles p
SET wallet_balance = public.get_wallet_balance(p.id);

-- 9. Admin Commission Audit RPC (for Admin Commission Audit tab & Withdrawals Payout Safety Check)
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
    -- Direct agent delivered profit
    SELECT ap.user_id, SUM(COALESCE(o.agent_profit, 0)) AS expected_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'delivered'
    GROUP BY ap.user_id
    UNION ALL
    -- Parent agent delivered profit
    SELECT ap.user_id, SUM(COALESCE(o.parent_agent_profit, 0)) AS expected_profit
    FROM public.orders o
    JOIN public.agent_profiles ap ON ap.id = o.parent_agent_id
    WHERE o.payment_status = 'paid' AND o.status = 'delivered'
    GROUP BY ap.user_id
    UNION ALL
    -- Grandparent agent delivered profit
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
      ROUND(COALESCE(SUM(CASE WHEN type = 'deposit' AND status = 'completed' THEN ABS(amount) ELSE 0 END), 0)::numeric, 2) AS total_deposits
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
      ROUND(COALESCE(public.get_wallet_balance(ap.user_id), 0)::numeric, 2) AS current_balance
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
      'total_agents_audited', COALESCE((SELECT COUNT(*) FROM agent_rows), 0)
    ),
    COALESCE((
      SELECT jsonb_agg(r ORDER BY ABS(r.variance_ghs) DESC, r.current_balance ASC, r.reversed_order_earnings DESC)
      FROM agent_rows r
    ), '[]'::jsonb)
  INTO v_summary, v_agents;

  RETURN jsonb_build_object('summary', v_summary, 'agents', v_agents);
END;
$$;

REVOKE ALL ON FUNCTION public.distribute_order_commissions(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distribute_order_commissions(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.admin_get_commission_audit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_commission_audit() TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
