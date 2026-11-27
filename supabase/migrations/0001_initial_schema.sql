-- COTA Initial Schema (PostgreSQL / Supabase)
-- Follows supabase-postgres-best-practices: strict RLS with (select auth.uid()),
-- indexed foreign keys, atomic wallet balance triggers, and zero-leakage defaults.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. invite_codes
CREATE TABLE public.invite_codes (
  code TEXT PRIMARY KEY,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  used_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invite_codes_select_own" ON public.invite_codes
  FOR SELECT TO authenticated
  USING (created_by = (select auth.uid()) OR used_by = (select auth.uid()));

CREATE POLICY "invite_codes_insert_own" ON public.invite_codes
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()));

-- 2. profiles
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Jugador',
  currency_code TEXT NOT NULL DEFAULT 'COP',
  privacy_mode BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (select auth.uid()));

CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (select auth.uid()));

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- 3. bookmakers
CREATE TABLE public.bookmakers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  current_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE INDEX idx_bookmakers_user_id ON public.bookmakers(user_id);

ALTER TABLE public.bookmakers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bookmakers_all_own" ON public.bookmakers
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 4. bets
CREATE TABLE public.bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bookmaker_id UUID NOT NULL REFERENCES public.bookmakers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'live', 'won', 'lost', 'cashout', 'void')),
  is_freebet BOOLEAN NOT NULL DEFAULT FALSE,
  stake NUMERIC(14,2) NOT NULL CHECK (stake >= 0),
  total_odds NUMERIC(10,4) NOT NULL CHECK (total_odds >= 1),
  potential_payout NUMERIC(14,2) NOT NULL DEFAULT 0,
  actual_payout NUMERIC(14,2) NOT NULL DEFAULT 0,
  share_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  is_shared BOOLEAN NOT NULL DEFAULT FALSE,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE INDEX idx_bets_user_placed ON public.bets(user_id, placed_at DESC);
CREATE INDEX idx_bets_status ON public.bets(status) WHERE status IN ('pending', 'live');
CREATE INDEX idx_bets_bookmaker_id ON public.bets(bookmaker_id);
CREATE INDEX idx_bets_share_token ON public.bets(share_token) WHERE is_shared = TRUE;

ALTER TABLE public.bets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bets_all_own" ON public.bets
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 5. bet_groups
CREATE TABLE public.bet_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id UUID NOT NULL REFERENCES public.bets(id) ON DELETE CASCADE,
  is_bet_builder BOOLEAN NOT NULL DEFAULT FALSE,
  group_odds NUMERIC(10,4) NOT NULL DEFAULT 1 CHECK (group_odds >= 1),
  match_external_id TEXT,
  match_name TEXT NOT NULL
);

CREATE INDEX idx_bet_groups_bet_id ON public.bet_groups(bet_id);

ALTER TABLE public.bet_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bet_groups_all_own" ON public.bet_groups
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_groups.bet_id AND b.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_groups.bet_id AND b.user_id = (select auth.uid())
    )
  );

-- 6. bet_legs
CREATE TABLE public.bet_legs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id UUID NOT NULL REFERENCES public.bets(id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.bet_groups(id) ON DELETE CASCADE,
  sport TEXT NOT NULL CHECK (sport IN ('nba', 'football')),
  league TEXT NOT NULL DEFAULT '',
  match_external_id TEXT,
  match_name TEXT NOT NULL,
  player_name TEXT,
  market_type TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT '>=' CHECK (operator IN ('>=', '<=', '=')),
  target_value NUMERIC(10,2) NOT NULL DEFAULT 0,
  current_value NUMERIC(10,2) NOT NULL DEFAULT 0,
  leg_odds NUMERIC(10,4) NOT NULL DEFAULT 1 CHECK (leg_odds >= 1),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'live', 'won', 'lost', 'void')),
  notified_at TIMESTAMPTZ
);

CREATE INDEX idx_bet_legs_bet_id ON public.bet_legs(bet_id);
CREATE INDEX idx_bet_legs_group_id ON public.bet_legs(group_id);
CREATE INDEX idx_bet_legs_active ON public.bet_legs(status, sport) WHERE status IN ('pending', 'live');

ALTER TABLE public.bet_legs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bet_legs_all_own" ON public.bet_legs
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_legs.bet_id AND b.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_legs.bet_id AND b.user_id = (select auth.uid())
    )
  );

-- 7. wallet_transactions
CREATE TABLE public.wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bookmaker_id UUID NOT NULL REFERENCES public.bookmakers(id) ON DELETE RESTRICT,
  bet_id UUID REFERENCES public.bets(id) ON DELETE SET NULL,
  type TEXT NOT NULL
    CHECK (type IN ('deposit', 'withdrawal', 'stake', 'payout', 'cashout', 'void_refund')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_wallet_tx_user_created ON public.wallet_transactions(user_id, created_at DESC);
CREATE INDEX idx_wallet_tx_bookmaker_id ON public.wallet_transactions(bookmaker_id);
CREATE INDEX idx_wallet_tx_bet_id ON public.wallet_transactions(bet_id);

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "wallet_transactions_all_own" ON public.wallet_transactions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 8. push_subscriptions
CREATE TABLE public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_push_subs_user_id ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "push_subscriptions_all_own" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- Atomic accounting trigger on wallet_transactions
CREATE OR REPLACE FUNCTION public.fn_sync_bookmaker_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_delta NUMERIC(14,2);
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_delta := CASE
      WHEN NEW.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN NEW.amount
      WHEN NEW.type IN ('withdrawal', 'stake') THEN -NEW.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_delta
    WHERE id = NEW.bookmaker_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_delta := CASE
      WHEN OLD.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN -OLD.amount
      WHEN OLD.type IN ('withdrawal', 'stake') THEN OLD.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_delta
    WHERE id = OLD.bookmaker_id;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Reverse OLD
    v_delta := CASE
      WHEN OLD.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN -OLD.amount
      WHEN OLD.type IN ('withdrawal', 'stake') THEN OLD.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_delta
    WHERE id = OLD.bookmaker_id;

    -- Apply NEW
    v_delta := CASE
      WHEN NEW.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN NEW.amount
      WHEN NEW.type IN ('withdrawal', 'stake') THEN -NEW.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_delta
    WHERE id = NEW.bookmaker_id;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_wallet_transactions_sync_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.wallet_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_bookmaker_balance();
