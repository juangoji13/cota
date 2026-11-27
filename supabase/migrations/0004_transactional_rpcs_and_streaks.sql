-- COTA Transactional RPCs, Group Integrity Trigger & SQL Streaks (v1.1.0)

-- 1. Enforce bet_legs.group_id belongs to the same bet_id
CREATE OR REPLACE FUNCTION public.fn_check_bet_leg_group()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.group_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.bet_groups g
      WHERE g.id = NEW.group_id AND g.bet_id = NEW.bet_id
    ) THEN
      RAISE EXCEPTION 'bet_legs.group_id must belong to the same bet_id';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_bet_leg_group ON public.bet_legs;
CREATE TRIGGER trg_check_bet_leg_group
  BEFORE INSERT OR UPDATE ON public.bet_legs
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_check_bet_leg_group();

-- 2. Transactional RPC: place_bet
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.bookmakers
    WHERE id = p_bookmaker_id AND user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Invalid bookmaker';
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

REVOKE ALL ON FUNCTION public.place_bet(UUID, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_bet(UUID, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, JSONB) TO authenticated;

-- 3. Transactional RPC: cashout_bet
CREATE OR REPLACE FUNCTION public.cashout_bet(
  p_bet_id UUID,
  p_amount NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_bookmaker_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.bets
  SET status = 'cashout',
      actual_payout = p_amount,
      settled_at = now()
  WHERE id = p_bet_id
    AND user_id = v_user_id
    AND status IN ('pending', 'live')
  RETURNING bookmaker_id INTO v_bookmaker_id;

  IF v_bookmaker_id IS NULL THEN
    RAISE EXCEPTION 'Bet not found or already settled';
  END IF;

  IF p_amount > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
    VALUES (v_user_id, v_bookmaker_id, p_bet_id, 'cashout', p_amount);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.cashout_bet(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cashout_bet(UUID, NUMERIC) TO authenticated;

-- 4. Transactional RPC: settle_bet_won
CREATE OR REPLACE FUNCTION public.settle_bet_won(p_bet_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_bookmaker_id UUID;
  v_payout NUMERIC(14,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.bets
  SET status = 'won',
      actual_payout = potential_payout,
      settled_at = now()
  WHERE id = p_bet_id
    AND user_id = v_user_id
    AND status IN ('pending', 'live')
  RETURNING bookmaker_id, potential_payout INTO v_bookmaker_id, v_payout;

  IF v_bookmaker_id IS NULL THEN
    RAISE EXCEPTION 'Bet not found or already settled';
  END IF;

  IF v_payout > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, bet_id, type, amount)
    VALUES (v_user_id, v_bookmaker_id, p_bet_id, 'payout', v_payout);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.settle_bet_won(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_bet_won(UUID) TO authenticated;

-- 5. Update get_performance_metrics to include current_streak, best_streak, and void consistency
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
    LEFT JOIN public.bets b ON b.bookmaker_id = bk.id AND b.placed_at >= p_from AND b.status IN ('won', 'lost', 'cashout', 'void')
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

  WITH ordered AS (
    SELECT status,
           placed_at,
           SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) OVER (ORDER BY placed_at) AS grp
    FROM public.bets
    WHERE user_id = v_user_id AND placed_at >= p_from AND status IN ('won', 'lost')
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

REVOKE ALL ON FUNCTION public.get_performance_metrics(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_performance_metrics(TIMESTAMPTZ) TO authenticated;
