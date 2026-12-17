-- COTA + NBA Analytics Integration: Phase 1.3
-- Transactional idempotent RPCs for prediction drafts, execution, and metric hardening.

-- 1. RPC: create_prediction_draft (idempotent, zero wallet_transactions impact)
CREATE OR REPLACE FUNCTION public.create_prediction_draft(
  p_external_reference TEXT,
  p_bookmaker_name TEXT DEFAULT NULL,
  p_total_odds NUMERIC DEFAULT 1,
  p_legs JSONB DEFAULT '[]'::jsonb,
  p_groups JSONB DEFAULT '[]'::jsonb,
  p_snapshot JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing_id UUID;
  v_existing_exec TEXT;
  v_bookmaker_id UUID := NULL;
  v_bet_id UUID;
  v_grp JSONB;
  v_grp_id UUID;
  v_grp_map JSONB := '{}'::jsonb;
  v_leg JSONB;
  v_leg_group_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_external_reference IS NULL OR length(trim(p_external_reference)) = 0 THEN
    RAISE EXCEPTION 'external_reference is required';
  END IF;

  IF p_legs IS NULL OR jsonb_typeof(p_legs) <> 'array' OR jsonb_array_length(p_legs) = 0 THEN
    RAISE EXCEPTION 'At least one leg is required';
  END IF;

  -- Idempotency check
  SELECT id, execution_status
  INTO v_existing_id, v_existing_exec
  FROM public.bets
  WHERE user_id = v_user_id
    AND source = 'nba_analytics'
    AND external_reference = p_external_reference
  FOR UPDATE;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'bet_id', v_existing_id,
      'deduplicated', TRUE,
      'execution_status', v_existing_exec
    );
  END IF;

  -- Optional bookmaker lookup by name (never blocks draft if omitted)
  IF p_bookmaker_name IS NOT NULL AND length(trim(p_bookmaker_name)) > 0 THEN
    SELECT id INTO v_bookmaker_id
    FROM public.bookmakers
    WHERE user_id = v_user_id AND lower(name) = lower(trim(p_bookmaker_name))
    LIMIT 1;
  END IF;

  INSERT INTO public.bets (
    user_id, bookmaker_id, status, is_freebet, stake, total_odds,
    potential_payout, actual_payout, source, external_reference,
    execution_status, prediction_status
  )
  VALUES (
    v_user_id,
    v_bookmaker_id,
    'draft',
    FALSE,
    0,
    GREATEST(COALESCE(p_total_odds, 1), 1),
    0,
    0,
    'nba_analytics',
    p_external_reference,
    'draft',
    'active'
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
        GREATEST(COALESCE((v_grp->>'group_odds')::NUMERIC, 1), 1),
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
      market_type, operator, target_value, current_value, leg_odds, status,
      selection_label, player_id, team_id, odds_source, odds_timestamp
    )
    VALUES (
      v_bet_id,
      v_leg_group_id,
      COALESCE(v_leg->>'sport', 'nba'),
      COALESCE(v_leg->>'league', 'NBA'),
      v_leg->>'match_external_id',
      COALESCE(v_leg->>'match_name', ''),
      v_leg->>'player_name',
      v_leg->>'market_type',
      COALESCE(v_leg->>'operator', '>='),
      COALESCE((v_leg->>'target_value')::NUMERIC, 0),
      0,
      GREATEST(COALESCE((v_leg->>'leg_odds')::NUMERIC, 1), 1),
      'pending',
      v_leg->>'selection_label',
      v_leg->>'player_id',
      v_leg->>'team_id',
      v_leg->>'odds_source',
      CASE WHEN v_leg->>'odds_timestamp' IS NOT NULL THEN (v_leg->>'odds_timestamp')::TIMESTAMPTZ ELSE NULL END
    );
  END LOOP;

  IF p_snapshot IS NOT NULL THEN
    INSERT INTO public.prediction_snapshots (
      bet_id, user_id, analysis_reference, prediction_model_version,
      estimated_probability, fair_odds, expected_value, suggested_stake,
      injury_context, analysis_snapshot
    )
    VALUES (
      v_bet_id,
      v_user_id,
      p_snapshot->>'analysis_reference',
      p_snapshot->>'prediction_model_version',
      (p_snapshot->>'estimated_probability')::NUMERIC,
      (p_snapshot->>'fair_odds')::NUMERIC,
      (p_snapshot->>'expected_value')::NUMERIC,
      (p_snapshot->>'suggested_stake')::NUMERIC,
      p_snapshot->'injury_context',
      p_snapshot->'analysis_snapshot'
    );
  END IF;

  RETURN jsonb_build_object(
    'bet_id', v_bet_id,
    'deduplicated', FALSE,
    'execution_status', 'draft'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_prediction_draft(TEXT, TEXT, NUMERIC, JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_prediction_draft(TEXT, TEXT, NUMERIC, JSONB, JSONB, JSONB) TO authenticated;

-- 2. RPC: execute_prediction_draft (atomic conversion from draft -> pending executed bet)
CREATE OR REPLACE FUNCTION public.execute_prediction_draft(
  p_bet_id UUID,
  p_bookmaker_id UUID,
  p_stake NUMERIC,
  p_total_odds NUMERIC,
  p_is_freebet BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_current_exec TEXT;
  v_current_balance NUMERIC(14,2);
  v_shortfall NUMERIC(14,2);
  v_potential_payout NUMERIC(14,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_stake IS NULL OR p_stake < 0 THEN
    RAISE EXCEPTION 'Invalid stake amount';
  END IF;

  IF p_total_odds IS NULL OR p_total_odds < 1 THEN
    RAISE EXCEPTION 'Invalid total_odds';
  END IF;

  SELECT execution_status
  INTO v_current_exec
  FROM public.bets
  WHERE id = p_bet_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bet not found';
  END IF;

  IF v_current_exec <> 'draft' THEN
    RAISE EXCEPTION 'Only draft predictions can be executed';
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

  v_potential_payout := CASE
    WHEN p_is_freebet THEN GREATEST(0, ROUND(p_stake * p_total_odds - p_stake, 2))
    ELSE ROUND(p_stake * p_total_odds, 2)
  END;

  UPDATE public.bets
  SET bookmaker_id = p_bookmaker_id,
      status = 'pending',
      is_freebet = p_is_freebet,
      stake = p_stake,
      total_odds = p_total_odds,
      potential_payout = v_potential_payout,
      execution_status = 'executed',
      prediction_status = 'converted',
      placed_at = now()
  WHERE id = p_bet_id AND user_id = v_user_id;

  IF NOT p_is_freebet AND p_stake > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
    VALUES (v_user_id, p_bookmaker_id, p_bet_id, 'stake', p_stake);
  END IF;

  RETURN jsonb_build_object(
    'bet_id', p_bet_id,
    'execution_status', 'executed',
    'potential_payout', v_potential_payout
  );
END;
$$;

REVOKE ALL ON FUNCTION public.execute_prediction_draft(UUID, UUID, NUMERIC, NUMERIC, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.execute_prediction_draft(UUID, UUID, NUMERIC, NUMERIC, BOOLEAN) TO authenticated;

-- 3. Harden existing RPCs: exclude non-executed drafts from wallet/performance metrics
CREATE OR REPLACE FUNCTION public.get_wallet_summary(
  p_from TIMESTAMPTZ DEFAULT date_trunc('year', now())
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_available NUMERIC(14,2) := 0;
  v_deposits NUMERIC(14,2) := 0;
  v_withdrawals NUMERIC(14,2) := 0;
  v_net_in_play NUMERIC(14,2) := 0;
  v_by_bookmaker JSONB := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(SUM(current_balance), 0),
         COALESCE(jsonb_agg(
           jsonb_build_object(
             'id', id,
             'name', name,
             'current_balance', current_balance,
             'is_active', is_active,
             'sort_order', sort_order
           ) ORDER BY sort_order, name
         ), '[]'::jsonb)
  INTO v_available, v_by_bookmaker
  FROM public.bookmakers
  WHERE user_id = v_user_id;

  SELECT
    COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN type = 'withdrawal' THEN ABS(amount) ELSE 0 END), 0)
  INTO v_deposits, v_withdrawals
  FROM public.wallet_transactions
  WHERE user_id = v_user_id
    AND created_at >= p_from;

  SELECT
    COALESCE(SUM(actual_payout), 0) -
    COALESCE(SUM(CASE WHEN is_freebet = FALSE THEN stake ELSE 0 END), 0)
  INTO v_net_in_play
  FROM public.bets
  WHERE user_id = v_user_id
    AND placed_at >= p_from
    AND execution_status = 'executed'
    AND status IN ('won', 'lost', 'cashout', 'void');

  RETURN jsonb_build_object(
    'available_balance', v_available,
    'by_bookmaker', v_by_bookmaker,
    'deposits', v_deposits,
    'withdrawals', v_withdrawals,
    'year_balance', (v_available + v_withdrawals) - v_deposits,
    'net_in_play', v_net_in_play
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_monthly_evolution(
  p_from TIMESTAMPTZ DEFAULT date_trunc('year', now())
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_rows JSONB := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(jsonb_agg(m ORDER BY m.month), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT to_char(date_trunc('month', placed_at), 'YYYY-MM') AS month,
           COALESCE(SUM(actual_payout) - SUM(CASE WHEN is_freebet = FALSE THEN stake ELSE 0 END), 0) AS net_balance,
           COUNT(*) AS total_bets
    FROM public.bets
    WHERE user_id = v_user_id
      AND placed_at >= p_from
      AND execution_status = 'executed'
      AND status IN ('won', 'lost', 'cashout', 'void')
    GROUP BY date_trunc('month', placed_at)
  ) m;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_performance_metrics(
  p_from TIMESTAMPTZ DEFAULT date_trunc('year', now())
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_real_staked NUMERIC(14,2) := 0;
  v_actual_payout NUMERIC(14,2) := 0;
  v_net_in_play NUMERIC(14,2) := 0;
  v_deposits NUMERIC(14,2) := 0;
  v_available NUMERIC(14,2) := 0;
  v_withdrawals NUMERIC(14,2) := 0;
  v_year_balance NUMERIC(14,2) := 0;
  v_won_count INTEGER := 0;
  v_lost_count INTEGER := 0;
  v_cashout_count INTEGER := 0;
  v_cashout_recovered NUMERIC(14,2) := 0;
  v_avg_won_odds NUMERIC(10,4) := 0;
  v_freebet_profit NUMERIC(14,2) := 0;
  v_avg_won_legs NUMERIC(10,2) := 0;
  v_legs_hit_rate NUMERIC(6,2) := 0;
  v_nba_hit_rate NUMERIC(6,2) := 0;
  v_football_hit_rate NUMERIC(6,2) := 0;
  v_best_market JSONB := NULL;
  v_weak_market JSONB := NULL;
  v_bookmaker_ranking JSONB := '[]'::jsonb;
  v_best_hit JSONB := NULL;
  v_current_streak INTEGER := 0;
  v_best_streak INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(SUM(current_balance), 0) INTO v_available
  FROM public.bookmakers WHERE user_id = v_user_id AND is_active = TRUE;

  SELECT
    COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN type = 'withdrawal' THEN ABS(amount) ELSE 0 END), 0)
  INTO v_deposits, v_withdrawals
  FROM public.wallet_transactions
  WHERE user_id = v_user_id AND created_at >= p_from;

  v_year_balance := (v_available + v_withdrawals) - v_deposits;

  SELECT
    COALESCE(SUM(CASE WHEN is_freebet = FALSE THEN stake ELSE 0 END), 0),
    COALESCE(SUM(actual_payout), 0),
    COUNT(*) FILTER (WHERE status = 'won'),
    COUNT(*) FILTER (WHERE status = 'lost'),
    COUNT(*) FILTER (WHERE status = 'cashout'),
    COALESCE(SUM(actual_payout) FILTER (WHERE status = 'cashout'), 0),
    COALESCE(AVG(total_odds) FILTER (WHERE status = 'won'), 0),
    COALESCE(SUM(actual_payout) FILTER (WHERE is_freebet = TRUE AND status IN ('won', 'cashout')), 0)
  INTO
    v_real_staked, v_actual_payout, v_won_count, v_lost_count,
    v_cashout_count, v_cashout_recovered, v_avg_won_odds, v_freebet_profit
  FROM public.bets
  WHERE user_id = v_user_id
    AND placed_at >= p_from
    AND execution_status = 'executed'
    AND status IN ('won', 'lost', 'cashout', 'void');

  v_net_in_play := v_actual_payout - v_real_staked;

  SELECT COALESCE(AVG(leg_cnt), 0) INTO v_avg_won_legs
  FROM (
    SELECT COUNT(l.id) AS leg_cnt
    FROM public.bets b
    JOIN public.bet_legs l ON l.bet_id = b.id
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from
      AND b.execution_status = 'executed' AND b.status = 'won'
    GROUP BY b.id
  ) t;

  SELECT
    CASE WHEN COUNT(*) FILTER (WHERE l.status IN ('won', 'lost')) = 0 THEN 0
      ELSE ROUND(100.0 * COUNT(*) FILTER (WHERE l.status = 'won') / COUNT(*) FILTER (WHERE l.status IN ('won', 'lost')), 2)
    END,
    CASE WHEN COUNT(*) FILTER (WHERE l.sport = 'nba' AND l.status IN ('won', 'lost')) = 0 THEN 0
      ELSE ROUND(100.0 * COUNT(*) FILTER (WHERE l.sport = 'nba' AND l.status = 'won') / COUNT(*) FILTER (WHERE l.sport = 'nba' AND l.status IN ('won', 'lost')), 2)
    END,
    CASE WHEN COUNT(*) FILTER (WHERE l.sport = 'football' AND l.status IN ('won', 'lost')) = 0 THEN 0
      ELSE ROUND(100.0 * COUNT(*) FILTER (WHERE l.sport = 'football' AND l.status = 'won') / COUNT(*) FILTER (WHERE l.sport = 'football' AND l.status IN ('won', 'lost')), 2)
    END
  INTO v_legs_hit_rate, v_nba_hit_rate, v_football_hit_rate
  FROM public.bet_legs l
  JOIN public.bets b ON b.id = l.bet_id
  WHERE b.user_id = v_user_id AND b.placed_at >= p_from AND b.execution_status = 'executed';

  SELECT jsonb_build_object('market_type', market_type, 'hit_rate', hit_rate, 'total', total)
  INTO v_best_market
  FROM (
    SELECT l.market_type,
           ROUND(100.0 * COUNT(*) FILTER (WHERE l.status = 'won') / COUNT(*), 2) AS hit_rate,
           COUNT(*) AS total
    FROM public.bet_legs l
    JOIN public.bets b ON b.id = l.bet_id
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from
      AND b.execution_status = 'executed' AND l.status IN ('won', 'lost')
    GROUP BY l.market_type
    HAVING COUNT(*) >= 5
    ORDER BY hit_rate DESC, total DESC
    LIMIT 1
  ) m;

  SELECT jsonb_build_object('market_type', market_type, 'hit_rate', hit_rate, 'total', total)
  INTO v_weak_market
  FROM (
    SELECT l.market_type,
           ROUND(100.0 * COUNT(*) FILTER (WHERE l.status = 'won') / COUNT(*), 2) AS hit_rate,
           COUNT(*) AS total
    FROM public.bet_legs l
    JOIN public.bets b ON b.id = l.bet_id
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from
      AND b.execution_status = 'executed' AND l.status IN ('won', 'lost')
    GROUP BY l.market_type
    HAVING COUNT(*) >= 5
    ORDER BY hit_rate ASC, total DESC
    LIMIT 1
  ) m;

  SELECT COALESCE(jsonb_agg(r ORDER BY r.net_profit DESC), '[]'::jsonb)
  INTO v_bookmaker_ranking
  FROM (
    SELECT bk.name,
           COALESCE(SUM(b.actual_payout) - SUM(CASE WHEN b.is_freebet = FALSE THEN b.stake ELSE 0 END), 0) AS net_profit,
           COUNT(b.id) AS total_bets
    FROM public.bookmakers bk
    LEFT JOIN public.bets b ON b.bookmaker_id = bk.id
      AND b.placed_at >= p_from
      AND b.execution_status = 'executed'
      AND b.status IN ('won', 'lost', 'cashout', 'void')
    WHERE bk.user_id = v_user_id
    GROUP BY bk.id, bk.name
  ) r;

  SELECT jsonb_build_object(
    'id', b.id,
    'total_odds', b.total_odds,
    'net_profit', CASE WHEN b.is_freebet THEN b.actual_payout ELSE b.actual_payout - b.stake END,
    'placed_at', b.placed_at
  )
  INTO v_best_hit
  FROM public.bets b
  WHERE b.user_id = v_user_id AND b.placed_at >= p_from
    AND b.execution_status = 'executed' AND b.status = 'won'
  ORDER BY (CASE WHEN b.is_freebet THEN b.actual_payout ELSE b.actual_payout - b.stake END) DESC, b.total_odds DESC
  LIMIT 1;

  WITH ordered AS (
    SELECT status,
           placed_at,
           SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) OVER (ORDER BY placed_at) AS grp
    FROM public.bets
    WHERE user_id = v_user_id AND placed_at >= p_from
      AND execution_status = 'executed' AND status IN ('won', 'lost')
  ),
  streaks AS (
    SELECT grp,
           COUNT(*) FILTER (WHERE status = 'won') AS win_len,
           MAX(placed_at) AS last_at
    FROM ordered
    GROUP BY grp
  )
  SELECT
    COALESCE(MAX(win_len), 0),
    COALESCE((SELECT win_len FROM streaks ORDER BY last_at DESC LIMIT 1), 0)
  INTO v_best_streak, v_current_streak
  FROM streaks;

  RETURN jsonb_build_object(
    'yield_pct', CASE WHEN v_real_staked = 0 THEN 0 ELSE ROUND((v_net_in_play / v_real_staked) * 100, 2) END,
    'deposit_growth_pct', CASE WHEN v_deposits = 0 THEN 0 ELSE ROUND((v_year_balance / v_deposits) * 100, 2) END,
    'avg_won_odds', ROUND(v_avg_won_odds, 2),
    'won_count', v_won_count,
    'lost_count', v_lost_count,
    'cashout_count', v_cashout_count,
    'cashout_recovered', v_cashout_recovered,
    'win_rate_pct', CASE WHEN (v_won_count + v_lost_count) = 0 THEN 0 ELSE ROUND(100.0 * v_won_count / (v_won_count + v_lost_count), 2) END,
    'legs_hit_rate_pct', v_legs_hit_rate,
    'avg_won_legs', ROUND(v_avg_won_legs, 2),
    'nba_hit_rate_pct', v_nba_hit_rate,
    'football_hit_rate_pct', v_football_hit_rate,
    'best_market', v_best_market,
    'weak_market', v_weak_market,
    'bookmaker_ranking', v_bookmaker_ranking,
    'freebet_profit', v_freebet_profit,
    'current_streak', v_current_streak,
    'best_streak', v_best_streak,
    'best_hit', v_best_hit
  );
END;
$$;

-- 4. Harden update_bet_details: validate non-negative stake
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

  IF p_stake IS NULL OR p_stake < 0 THEN
    RAISE EXCEPTION 'Invalid stake amount';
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
