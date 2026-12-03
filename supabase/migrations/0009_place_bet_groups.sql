-- COTA Persist Bet Builder groups in place_bet RPC (v1.3.7)

CREATE OR REPLACE FUNCTION public.place_bet(
  p_bookmaker_id UUID,
  p_status TEXT,
  p_is_freebet BOOLEAN,
  p_stake NUMERIC,
  p_total_odds NUMERIC,
  p_potential_payout NUMERIC,
  p_actual_payout NUMERIC,
  p_legs JSONB,
  p_groups JSONB DEFAULT '[]'::jsonb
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
  v_grp JSONB;
  v_grp_id UUID;
  v_grp_map JSONB := '{}'::jsonb;
  v_leg_group_id UUID;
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

  IF p_groups IS NOT NULL AND jsonb_typeof(p_groups) = 'array' THEN
    FOR v_grp IN SELECT * FROM jsonb_array_elements(p_groups)
    LOOP
      INSERT INTO public.bet_groups (
        bet_id, is_bet_builder, group_odds, match_external_id, match_name
      )
      VALUES (
        v_bet_id,
        COALESCE((v_grp->>'is_bet_builder')::BOOLEAN, TRUE),
        COALESCE((v_grp->>'group_odds')::NUMERIC, 1),
        v_grp->>'match_external_id',
        COALESCE(v_grp->>'match_name', '')
      )
      RETURNING id INTO v_grp_id;

      IF v_grp->>'id' IS NOT NULL THEN
        v_grp_map := jsonb_set(v_grp_map, ARRAY[v_grp->>'id'], to_jsonb(v_grp_id::text));
      END IF;
    END LOOP;
  END IF;

  FOR v_leg IN SELECT * FROM jsonb_array_elements(p_legs)
  LOOP
    v_leg_group_id := NULL;
    IF v_leg->>'group_id' IS NOT NULL AND v_grp_map ? (v_leg->>'group_id') THEN
      v_leg_group_id := (v_grp_map->>(v_leg->>'group_id'))::UUID;
    END IF;

    INSERT INTO public.bet_legs (
      bet_id, group_id, sport, league, match_external_id, match_name, player_name,
      market_type, operator, target_value, current_value, leg_odds, status
    )
    VALUES (
      v_bet_id,
      v_leg_group_id,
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

REVOKE ALL ON FUNCTION public.place_bet(UUID, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_bet(UUID, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, JSONB, JSONB) TO authenticated;
