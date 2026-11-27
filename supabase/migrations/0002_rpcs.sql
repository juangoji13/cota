-- COTA RPCs: Invite Redemption, Public Shared Bet (Zero Amount Leakage), & Financial Metrics

-- 1. Redeem Invite Code & Bootstrap User Bookmakers
CREATE OR REPLACE FUNCTION public.redeem_invite_code(
  p_code TEXT,
  p_display_name TEXT DEFAULT 'Jugador'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_updated INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.invite_codes
  SET used_by = v_user_id,
      used_at = now()
  WHERE code = p_code
    AND used_by IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profiles (id, display_name)
  VALUES (v_user_id, COALESCE(NULLIF(trim(p_display_name), ''), 'Jugador'))
  ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name;

  INSERT INTO public.bookmakers (user_id, name, sort_order)
  VALUES
    (v_user_id, 'BetPlay', 1),
    (v_user_id, 'RushBet', 2),
    (v_user_id, 'Betano', 3)
  ON CONFLICT (user_id, name) DO NOTHING;

  RETURN TRUE;
END;
$$;

-- 2. Public Shared Bet RPC (STRICT: Never exposes stake, potential_payout, actual_payout, or user_id)
CREATE OR REPLACE FUNCTION public.get_shared_bet(p_token UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'id', b.id,
    'status', b.status,
    'is_freebet', b.is_freebet,
    'total_odds', b.total_odds,
    'placed_at', b.placed_at,
    'settled_at', b.settled_at,
    'bookmaker_name', bk.name,
    'legs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'sport', l.sport,
          'league', l.league,
          'match_name', l.match_name,
          'player_name', l.player_name,
          'market_type', l.market_type,
          'operator', l.operator,
          'target_value', l.target_value,
          'current_value', l.current_value,
          'leg_odds', l.leg_odds,
          'status', l.status
        )
        ORDER BY l.id
      )
      FROM public.bet_legs l
      WHERE l.bet_id = b.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM public.bets b
  JOIN public.bookmakers bk ON bk.id = b.bookmaker_id
  WHERE b.share_token = p_token
    AND b.is_shared = TRUE;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_shared_bet(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_bet(UUID) TO anon, authenticated;

-- 3. Wallet Summary RPC (Section 7.1)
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

-- 4. Performance Metrics RPC (Section 7.2)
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(SUM(current_balance), 0) INTO v_available
  FROM public.bookmakers WHERE user_id = v_user_id;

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
    AND status IN ('won', 'lost', 'cashout', 'void');

  v_net_in_play := v_actual_payout - v_real_staked;

  SELECT COALESCE(AVG(leg_cnt), 0) INTO v_avg_won_legs
  FROM (
    SELECT COUNT(l.id) AS leg_cnt
    FROM public.bets b
    JOIN public.bet_legs l ON l.bet_id = b.id
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from AND b.status = 'won'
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
  WHERE b.user_id = v_user_id AND b.placed_at >= p_from;

  SELECT jsonb_build_object('market_type', market_type, 'hit_rate', hit_rate, 'total', total)
  INTO v_best_market
  FROM (
    SELECT l.market_type,
           ROUND(100.0 * COUNT(*) FILTER (WHERE l.status = 'won') / COUNT(*), 2) AS hit_rate,
           COUNT(*) AS total
    FROM public.bet_legs l
    JOIN public.bets b ON b.id = l.bet_id
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from AND l.status IN ('won', 'lost')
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
    WHERE b.user_id = v_user_id AND b.placed_at >= p_from AND l.status IN ('won', 'lost')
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
    LEFT JOIN public.bets b ON b.bookmaker_id = bk.id AND b.placed_at >= p_from AND b.status IN ('won', 'lost', 'cashout')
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
  WHERE b.user_id = v_user_id AND b.placed_at >= p_from AND b.status = 'won'
  ORDER BY (CASE WHEN b.is_freebet THEN b.actual_payout ELSE b.actual_payout - b.stake END) DESC, b.total_odds DESC
  LIMIT 1;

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
    'best_hit', v_best_hit
  );
END;
$$;

-- 5. Monthly Evolution RPC (Section 7.3)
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
      AND status IN ('won', 'lost', 'cashout', 'void')
    GROUP BY date_trunc('month', placed_at)
  ) m;

  RETURN v_rows;
END;
$$;
