-- COTA Auto-deposit on bet placement & backfill negative balances (v1.2.1)

-- 1. Backfill any existing negative bookmaker balances as automatic deposits
-- so prior bets placed without an explicit deposit are accounted for accurately.
DO $$
DECLARE
  v_bk RECORD;
BEGIN
  FOR v_bk IN
    SELECT id, user_id, current_balance
    FROM public.bookmakers
    WHERE current_balance < 0
  LOOP
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, type, amount)
    VALUES (v_bk.user_id, v_bk.id, 'deposit', ABS(v_bk.current_balance));
  END LOOP;
END;
$$;

-- 2. Update place_bet RPC to automatically record a deposit for any shortfall
-- when placing a real-money bet without sufficient balance in that bookmaker.
CREATE OR REPLACE FUNCTION public.place_bet(
  p_bookmaker_id UUID,
  p_status TEXT,
  p_is_freebet BOOLEAN,
  p_stake NUMERIC,
  p_total_odds NUMERIC,
  p_potential_payout NUMERIC,
  p_actual_payout NUMERIC,
  p_legs JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_bet_id UUID;
  v_leg JSONB;
  v_current_balance NUMERIC(14,2);
  v_shortfall NUMERIC(14,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT current_balance
  INTO v_current_balance
  FROM public.bookmakers
  WHERE id = p_bookmaker_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid bookmaker';
  END IF;

  IF NOT p_is_freebet AND p_stake > 0 AND v_current_balance < p_stake THEN
    v_shortfall := ROUND(p_stake - v_current_balance, 2);
    IF v_shortfall > 0 THEN
      INSERT INTO public.wallet_transactions (user_id, bookmaker_id, type, amount)
      VALUES (v_user_id, p_bookmaker_id, 'deposit', v_shortfall);
    END IF;
  END IF;

  INSERT INTO public.bets (
    user_id, bookmaker_id, status, is_freebet, stake, total_odds,
    potential_payout, actual_payout,
    settled_at
  )
  VALUES (
    v_user_id, p_bookmaker_id, p_status, p_is_freebet, p_stake, p_total_odds,
    p_potential_payout, p_actual_payout,
    CASE WHEN p_status IN ('won', 'lost', 'cashout', 'void') THEN now() ELSE NULL END
  )
  RETURNING id INTO v_bet_id;

  FOR v_leg IN SELECT * FROM jsonb_array_elements(p_legs)
  LOOP
    INSERT INTO public.bet_legs (
      bet_id, sport, league, match_external_id, match_name, player_name,
      market_type, operator, target_value, current_value, leg_odds, status
    )
    VALUES (
      v_bet_id,
      v_leg->>'sport',
      COALESCE(v_leg->>'league', ''),
      v_leg->>'match_external_id',
      v_leg->>'match_name',
      v_leg->>'player_name',
      v_leg->>'market_type',
      COALESCE(v_leg->>'operator', '>='),
      COALESCE((v_leg->>'target_value')::NUMERIC, 0),
      COALESCE((v_leg->>'current_value')::NUMERIC, 0),
      COALESCE((v_leg->>'leg_odds')::NUMERIC, 1),
      COALESCE(v_leg->>'status', 'pending')
    );
  END LOOP;

  IF NOT p_is_freebet AND p_stake > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
    VALUES (v_user_id, p_bookmaker_id, v_bet_id, 'stake', p_stake);
  END IF;

  IF p_status IN ('won', 'cashout') AND p_actual_payout > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
    VALUES (
      v_user_id,
      p_bookmaker_id,
      v_bet_id,
      CASE WHEN p_status = 'cashout' THEN 'cashout' ELSE 'payout' END,
      p_actual_payout
    );
  END IF;

  RETURN v_bet_id;
END;
$$;
