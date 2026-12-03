-- COTA Transactional Void Refund & Stake Edit RPCs (v1.3.8)

-- 1. RPC: void_bet_refund
-- Atomically marks a bet as void and inserts a void_refund transaction if not already refunded.
CREATE OR REPLACE FUNCTION public.void_bet_refund(p_bet_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_bookmaker_id UUID;
  v_is_freebet BOOLEAN;
  v_stake NUMERIC(14,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT bookmaker_id, is_freebet, stake
  INTO v_bookmaker_id, v_is_freebet, v_stake
  FROM public.bets
  WHERE id = p_bet_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bet not found';
  END IF;

  UPDATE public.bets
  SET status = 'void',
      actual_payout = CASE WHEN v_is_freebet THEN 0 ELSE v_stake END,
      settled_at = COALESCE(settled_at, now())
  WHERE id = p_bet_id AND user_id = v_user_id;

  IF NOT v_is_freebet AND v_stake > 0 THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.wallet_transactions
      WHERE bet_id = p_bet_id AND type = 'void_refund'
    ) THEN
      INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
      VALUES (v_user_id, v_bookmaker_id, p_bet_id, 'void_refund', v_stake);
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.void_bet_refund(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_bet_refund(UUID) TO authenticated;

-- 2. RPC: update_bet_details
-- Updates bet fields and keeps the associated stake wallet_transaction in sync.
CREATE OR REPLACE FUNCTION public.update_bet_details(
  p_bet_id UUID,
  p_stake NUMERIC,
  p_total_odds NUMERIC,
  p_potential_payout NUMERIC,
  p_status TEXT,
  p_actual_payout NUMERIC,
  p_settled_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_is_freebet BOOLEAN;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT is_freebet
  INTO v_is_freebet
  FROM public.bets
  WHERE id = p_bet_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bet not found';
  END IF;

  UPDATE public.bets
  SET stake = p_stake,
      total_odds = p_total_odds,
      potential_payout = p_potential_payout,
      status = p_status,
      actual_payout = p_actual_payout,
      settled_at = p_settled_at
  WHERE id = p_bet_id AND user_id = v_user_id;

  IF NOT v_is_freebet THEN
    UPDATE public.wallet_transactions
    SET amount = p_stake
    WHERE bet_id = p_bet_id
      AND user_id = v_user_id
      AND type = 'stake';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_bet_details(UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_bet_details(UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TIMESTAMPTZ) TO authenticated;
