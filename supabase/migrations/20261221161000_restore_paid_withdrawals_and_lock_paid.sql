-- Migration: 20261221161000_restore_paid_withdrawals_and_lock_paid.sql
-- Purpose:
--   1. Restore the 17 historical already-paid withdrawals (June–Dec 17, 2026, GHS 1,720.95)
--      that were accidentally reversed between 15:55–15:58 UTC back to 'paid',
--      and restore their linked wallet_transactions deductions back to 'completed'.
--   2. Lock 'paid' withdrawals permanently inside admin_process_withdrawal() so already-paid
--      payouts can never be reversed or re-credited to agent wallets; only new unpaid
--      ('pending' / 'approved') requests can be accepted (mark_paid) or rejected/reversed.
--   3. Resync profiles.wallet_balance from get_wallet_balance(id).

BEGIN;

-- 1. Restore the 17 already-paid withdrawals and their linked wallet deductions
WITH target_paid AS (
  SELECT id
  FROM public.withdrawals
  WHERE id IN (
    '894755e8-e0ae-471e-a906-a28221237bfb',
    '33986568-904c-49fb-91f4-2fd65c839b9c',
    '9bbccf4a-d5cb-40c4-8e29-997964526b17',
    '4f1b5fb8-d93b-41a6-81af-8a8f114d3cd5',
    '2c774959-80ae-4a42-9942-b09e8ab5cf6a',
    '66fc3120-20fb-47dd-adf9-da85bf634489',
    'a3034365-84f8-4648-be81-1e26b03464ea',
    'a71614f9-90ed-4a38-adca-bc2dbaf6ab1d',
    '12cf38c8-1a8d-4a3c-8c95-89f14636886a',
    '5bf92680-eac2-4a75-aa25-f14805e0e6b3',
    '95282516-a702-42fb-9c9e-ff5c6956a9ae',
    '44766ca6-dd22-4b32-b3f5-fa60a20c5356',
    'ec6b996f-4959-4439-b8a3-e4177592cdcc',
    '26cb8d24-b5dd-49eb-bc80-656680192664',
    'f91e63a2-de9e-4cf1-8c2f-b5968c8eb289',
    'e333fe3c-0cf8-4c14-b539-f2ad76e31048',
    '32ce321c-95be-409b-b6f4-9776228b48f2'
  )
),
restored_w AS (
  UPDATE public.withdrawals w
  SET
    status = 'paid',
    admin_note = NULL,
    updated_at = now()
  FROM target_paid tp
  WHERE w.id = tp.id
  RETURNING w.id
)
UPDATE public.wallet_transactions wt
SET
  status = 'completed',
  description = regexp_replace(COALESCE(wt.description, 'Withdrawal'), '\s*\[REVERSED:[^\]]*\]', '', 'g')
FROM restored_w rw
WHERE wt.related_withdrawal_id = rw.id
  AND wt.type = 'withdrawal';

-- Remove the accidental "Withdrawal Reversed" in-app notifications sent during 15:55-15:58 UTC
DELETE FROM public.app_notifications
WHERE title = 'Withdrawal Reversed'
  AND created_at >= '2026-12-21 15:54:00+00'
  AND created_at <= '2026-12-21 15:59:00+00';

-- 2. Lock 'paid' withdrawals inside admin_process_withdrawal() so already-paid withdrawals stay deducted permanently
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

  -- Enforce strict state transitions (paid, rejected, and reversed are terminal)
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

  -- Update the EXACT linked wallet_transactions row (never touches sibling withdrawals)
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

  -- Defensive 1-row fallback ONLY if a legacy row somehow lacked related_withdrawal_id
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

  -- Insert in-app notification for the agent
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
    INSERT INTO public.app_notifications (user_id, title, message, type, metadata)
    VALUES (
      v_w.user_id,
      v_notif_title,
      v_notif_message,
      v_notif_type,
      jsonb_build_object('withdrawal_id', v_w.id, 'action', p_action, 'amount', v_w.amount)
    );
  END IF;

  -- Ensure profiles.wallet_balance is immediately in sync
  UPDATE public.profiles
  SET wallet_balance = public.get_wallet_balance(id)
  WHERE id = v_w.user_id;

  RETURN v_w;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT) TO service_role;

-- 3. Immediately resync every profile's cached wallet_balance
UPDATE public.profiles
SET wallet_balance = public.get_wallet_balance(id);

COMMIT;
