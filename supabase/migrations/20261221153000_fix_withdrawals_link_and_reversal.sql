-- Migration: 20261221153000_fix_withdrawals_link_and_reversal.sql
-- Purpose:
--   1. Add 'reversed' status to withdrawal_status enum (must run outside BEGIN/COMMIT).
--   2. Link wallet_transactions -> withdrawals 1-to-1 via related_withdrawal_id (with backfill & unique index).
--   3. Provide concurrency-safe create_withdrawal_request() RPC (eliminates double-spend race condition).
--   4. Provide atomic admin_process_withdrawal() (approve, mark_paid, reject, reverse) and
--      admin_reverse_all_pending_withdrawals() RPCs with strict state-transition guards & notifications.
--   5. Reverse all currently pending & approved (unpaid) withdrawal requests cleanly and resync wallet balances.

ALTER TYPE public.withdrawal_status ADD VALUE IF NOT EXISTS 'reversed';

BEGIN;

-- 1. Link wallet_transactions directly to withdrawals (1-to-1)
ALTER TABLE public.wallet_transactions
  ADD COLUMN IF NOT EXISTS related_withdrawal_id UUID REFERENCES public.withdrawals(id) ON DELETE SET NULL;

-- Backfill existing withdrawal ledger rows to their exact matching withdrawal row (1-to-1 by user, amount, chronological order)
WITH numbered_w AS (
  SELECT
    id,
    user_id,
    ABS(amount) AS abs_amt,
    ROW_NUMBER() OVER (PARTITION BY user_id, ABS(amount) ORDER BY created_at ASC, id ASC) AS rn
  FROM public.withdrawals
),
numbered_tx AS (
  SELECT
    id,
    user_id,
    ABS(amount) AS abs_amt,
    ROW_NUMBER() OVER (PARTITION BY user_id, ABS(amount) ORDER BY created_at ASC, id ASC) AS rn
  FROM public.wallet_transactions
  WHERE type = 'withdrawal'
    AND related_withdrawal_id IS NULL
)
UPDATE public.wallet_transactions wt
SET related_withdrawal_id = nw.id
FROM numbered_tx nt
JOIN numbered_w nw
  ON nw.user_id = nt.user_id
 AND nw.abs_amt = nt.abs_amt
 AND nw.rn = nt.rn
WHERE wt.id = nt.id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_tx_withdrawal
  ON public.wallet_transactions (related_withdrawal_id)
  WHERE related_withdrawal_id IS NOT NULL AND type = 'withdrawal';

-- 2. Atomic concurrency-safe withdrawal creation RPC (prevents double-spend clicks)
CREATE OR REPLACE FUNCTION public.create_withdrawal_request(
  p_user_id UUID,
  p_amount NUMERIC,
  p_momo_number TEXT,
  p_momo_name TEXT,
  p_momo_network TEXT
)
RETURNS public.withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_amount NUMERIC := ROUND(COALESCE(p_amount, 0)::numeric, 2);
  v_balance NUMERIC := 0;
  v_min_withdrawal NUMERIC := 50;
  v_withdrawal public.withdrawals;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF v_clean_amount <= 0 THEN
    RAISE EXCEPTION 'Enter a valid withdrawal amount';
  END IF;
  IF trim(COALESCE(p_momo_number, '')) = '' OR trim(COALESCE(p_momo_name, '')) = '' OR trim(COALESCE(p_momo_network, '')) = '' THEN
    RAISE EXCEPTION 'Please fill in all MoMo details';
  END IF;

  -- Serialize concurrent withdrawal attempts for this user
  PERFORM pg_advisory_xact_lock(hashtext('withdraw:' || p_user_id::text));

  SELECT COALESCE(NULLIF(trim(value::text, '"'), '')::numeric, 50)
  INTO v_min_withdrawal
  FROM public.app_settings
  WHERE key = 'min_withdrawal';

  IF v_min_withdrawal IS NULL OR v_min_withdrawal <= 0 THEN
    v_min_withdrawal := 50;
  END IF;

  v_balance := COALESCE(public.get_wallet_balance(p_user_id), 0);

  IF v_balance < v_min_withdrawal THEN
    RAISE EXCEPTION 'Minimum balance required for withdrawal is GHS %. Your current balance is GHS %.',
      TO_CHAR(v_min_withdrawal, 'FM999,990.00'),
      TO_CHAR(v_balance, 'FM999,990.00');
  END IF;
  IF v_clean_amount < v_min_withdrawal THEN
    RAISE EXCEPTION 'Minimum withdrawal amount is GHS %.', TO_CHAR(v_min_withdrawal, 'FM999,990.00');
  END IF;
  IF v_clean_amount > v_balance THEN
    RAISE EXCEPTION 'Withdrawal amount (GHS %) exceeds your available balance (GHS %).',
      TO_CHAR(v_clean_amount, 'FM999,990.00'),
      TO_CHAR(v_balance, 'FM999,990.00');
  END IF;

  INSERT INTO public.withdrawals (
    user_id, amount, momo_number, momo_name, momo_network, status
  ) VALUES (
    p_user_id, v_clean_amount, trim(p_momo_number), trim(p_momo_name), trim(p_momo_network), 'pending'
  )
  RETURNING * INTO v_withdrawal;

  INSERT INTO public.wallet_transactions (
    user_id, type, amount, status, related_withdrawal_id, description
  ) VALUES (
    p_user_id,
    'withdrawal',
    v_clean_amount,
    'pending',
    v_withdrawal.id,
    'Withdrawal request to ' || trim(p_momo_network) || ' ' || trim(p_momo_number)
  );

  RETURN v_withdrawal;
END;
$$;

-- 3. Atomic Admin Withdrawal Processing RPC (approve, mark_paid, reject, reverse)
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
  v_tx_id UUID;
  v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
  v_notif_title TEXT;
  v_notif_msg TEXT;
  v_notif_type TEXT := 'info';
BEGIN
  IF p_action NOT IN ('approve', 'mark_paid', 'reject', 'reverse') THEN
    RAISE EXCEPTION 'Invalid withdrawal action: %', p_action;
  END IF;

  SELECT * INTO v_w FROM public.withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

  -- Enforce legal state transitions
  IF p_action = 'approve' AND v_w.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending withdrawals can be approved (current status: %)', v_w.status;
  END IF;
  IF p_action = 'mark_paid' AND v_w.status NOT IN ('pending', 'approved') THEN
    RAISE EXCEPTION 'Only pending or approved withdrawals can be marked paid (current status: %)', v_w.status;
  END IF;
  IF p_action = 'reject' AND v_w.status NOT IN ('pending', 'approved') THEN
    RAISE EXCEPTION 'Only pending or approved withdrawals can be rejected (current status: %). Use reverse for paid payouts.', v_w.status;
  END IF;
  IF p_action = 'reverse' AND v_w.status NOT IN ('pending', 'approved', 'paid') THEN
    RAISE EXCEPTION 'Withdrawal is already % and cannot be reversed again.', v_w.status;
  END IF;

  -- Locate exact linked wallet_transactions row (with safe 1-row fallback for legacy unlinked rows)
  SELECT id INTO v_tx_id
  FROM public.wallet_transactions
  WHERE related_withdrawal_id = v_w.id AND type = 'withdrawal'
  LIMIT 1;

  IF v_tx_id IS NULL THEN
    SELECT id INTO v_tx_id
    FROM public.wallet_transactions
    WHERE user_id = v_w.user_id
      AND type = 'withdrawal'
      AND ABS(amount) = ABS(v_w.amount)
      AND status IN ('pending', 'completed')
    ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - v_w.created_at))) ASC
    LIMIT 1;
  END IF;

  IF p_action = 'approve' THEN
    UPDATE public.withdrawals
    SET status = 'approved',
        admin_note = COALESCE(v_clean_note, admin_note),
        processed_at = now(),
        updated_at = now()
    WHERE id = v_w.id
    RETURNING * INTO v_w;

    RETURN v_w;
  END IF;

  IF p_action = 'mark_paid' THEN
    UPDATE public.withdrawals
    SET status = 'paid',
        admin_note = COALESCE(v_clean_note, admin_note),
        processed_at = now(),
        updated_at = now()
    WHERE id = v_w.id
    RETURNING * INTO v_w;

    IF v_tx_id IS NOT NULL THEN
      UPDATE public.wallet_transactions
      SET status = 'completed',
          related_withdrawal_id = v_w.id
      WHERE id = v_tx_id;
    ELSE
      INSERT INTO public.wallet_transactions (
        user_id, type, amount, status, related_withdrawal_id, description
      ) VALUES (
        v_w.user_id, 'withdrawal', ABS(v_w.amount), 'completed', v_w.id,
        'Paid withdrawal to ' || v_w.momo_network || ' ' || v_w.momo_number
      );
    END IF;

    v_notif_title := 'Withdrawal Paid! 💸';
    v_notif_msg := 'Your withdrawal of GHS ' || TO_CHAR(ABS(v_w.amount), 'FM999,990.00') || ' has been sent to ' || v_w.momo_network || ' ' || v_w.momo_number || '.';
    v_notif_type := 'success';

  ELSIF p_action = 'reject' THEN
    UPDATE public.withdrawals
    SET status = 'rejected',
        admin_note = COALESCE(v_clean_note, 'Rejected by Admin'),
        processed_at = now(),
        updated_at = now()
    WHERE id = v_w.id
    RETURNING * INTO v_w;

    IF v_tx_id IS NOT NULL THEN
      UPDATE public.wallet_transactions
      SET status = 'reversed',
          related_withdrawal_id = v_w.id,
          description = COALESCE(description, 'Withdrawal') || ' [REJECTED: ' || COALESCE(v_clean_note, 'Rejected by Admin') || ']'
      WHERE id = v_tx_id;
    END IF;

    v_notif_title := 'Withdrawal Request Rejected';
    v_notif_msg := 'Your withdrawal request of GHS ' || TO_CHAR(ABS(v_w.amount), 'FM999,990.00') || ' was rejected and the funds were returned to your wallet.' ||
      CASE WHEN v_clean_note IS NOT NULL THEN ' Reason: ' || v_clean_note ELSE '' END;
    v_notif_type := 'warning';

  ELSIF p_action = 'reverse' THEN
    UPDATE public.withdrawals
    SET status = 'reversed',
        admin_note = COALESCE(v_clean_note, 'Reversed by Admin'),
        processed_at = now(),
        updated_at = now()
    WHERE id = v_w.id
    RETURNING * INTO v_w;

    IF v_tx_id IS NOT NULL THEN
      UPDATE public.wallet_transactions
      SET status = 'reversed',
          related_withdrawal_id = v_w.id,
          description = COALESCE(description, 'Withdrawal') || ' [REVERSED: ' || COALESCE(v_clean_note, 'Reversed by Admin') || ']'
      WHERE id = v_tx_id;
    END IF;

    v_notif_title := 'Withdrawal Reversed to Wallet';
    v_notif_msg := 'Your withdrawal of GHS ' || TO_CHAR(ABS(v_w.amount), 'FM999,990.00') || ' was reversed back into your wallet balance.' ||
      CASE WHEN v_clean_note IS NOT NULL THEN ' Note: ' || v_clean_note ELSE '' END;
    v_notif_type := 'info';
  END IF;

  INSERT INTO public.app_notifications (
    title, message, type, sound_name, target_user_id, is_global
  ) VALUES (
    v_notif_title, v_notif_msg, v_notif_type, 'default', v_w.user_id, false
  );

  RETURN v_w;
END;
$$;

-- 4. Bulk Reverse All Pending / Approved (Unpaid) Withdrawals RPC
CREATE OR REPLACE FUNCTION public.admin_reverse_all_pending_withdrawals(
  p_note TEXT DEFAULT 'Reversed by Admin during wallet reconciliation — please review your updated balance and re-submit if needed.'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_count INTEGER := 0;
  v_total NUMERIC := 0;
  v_user_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  FOR r IN
    SELECT id, user_id, amount
    FROM public.withdrawals
    WHERE status IN ('pending', 'approved')
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    PERFORM public.admin_process_withdrawal(r.id, 'reverse', p_note);
    v_count := v_count + 1;
    v_total := v_total + ABS(r.amount);
    v_user_ids := array_append(v_user_ids, r.user_id);
  END LOOP;

  RETURN jsonb_build_object(
    'reversed_count', v_count,
    'reversed_total_ghs', ROUND(v_total::numeric, 2),
    'affected_user_ids', to_jsonb(ARRAY(SELECT DISTINCT unnest(v_user_ids)))
  );
END;
$$;

-- Lock down internal RPCs to service_role only (called through authenticated Edge Functions)
REVOKE ALL ON FUNCTION public.create_withdrawal_request(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_withdrawal_request(UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.admin_reverse_all_pending_withdrawals(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reverse_all_pending_withdrawals(TEXT) TO service_role;

-- 5. One-time reversal of all currently pending & approved (unpaid) withdrawal requests
SELECT public.admin_reverse_all_pending_withdrawals(
  'Reversed by Admin during wallet profit reconciliation — please review your updated balance and re-submit if needed.'
);

-- 6. Resync all profiles.wallet_balance cleanly
UPDATE public.profiles p
SET wallet_balance = public.get_wallet_balance(p.id);

COMMIT;

NOTIFY pgrst, 'reload schema';
