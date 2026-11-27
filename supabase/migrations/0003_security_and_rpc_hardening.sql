-- COTA Security & RPC Hardening Migration (Audit v1.0.1)

-- 1. Index hygiene on invite_codes and redundant index cleanup
CREATE INDEX IF NOT EXISTS idx_invite_codes_created_by ON public.invite_codes(created_by);
CREATE INDEX IF NOT EXISTS idx_invite_codes_used_by ON public.invite_codes(used_by);
DROP INDEX IF EXISTS public.idx_bookmakers_user_id;
DROP INDEX IF EXISTS public.idx_bets_share_token;

-- 2. Lock down invite_codes creation (prevent any authenticated user from minting invites)
DROP POLICY IF EXISTS "invite_codes_insert_own" ON public.invite_codes;

-- Public helper to validate an invite code BEFORE calling auth.signUp()
CREATE OR REPLACE FUNCTION public.validate_invite_code(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.invite_codes
    WHERE code = trim(p_code)
      AND used_by IS NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_invite_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_invite_code(TEXT) TO anon, authenticated;

-- 3. Prevent cross-tenant bookmaker_id / bet_id references in bets & wallet_transactions
DROP POLICY IF EXISTS "bets_all_own" ON public.bets;
CREATE POLICY "bets_all_own" ON public.bets
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.bookmakers bk
      WHERE bk.id = bookmaker_id AND bk.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "wallet_transactions_all_own" ON public.wallet_transactions;
CREATE POLICY "wallet_transactions_all_own" ON public.wallet_transactions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.bookmakers bk
      WHERE bk.id = bookmaker_id AND bk.user_id = (select auth.uid())
    )
    AND (
      bet_id IS NULL OR EXISTS (
        SELECT 1 FROM public.bets b
        WHERE b.id = bet_id AND b.user_id = (select auth.uid())
      )
    )
  );

-- 4. Prevent direct client tampering of bookmakers.current_balance
CREATE OR REPLACE FUNCTION public.fn_guard_bookmaker_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.current_balance IS DISTINCT FROM OLD.current_balance
     AND pg_trigger_depth() = 0
     AND current_user = 'authenticated' THEN
    RAISE EXCEPTION 'current_balance can only be modified via wallet_transactions';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_bookmaker_balance ON public.bookmakers;
CREATE TRIGGER trg_guard_bookmaker_balance
  BEFORE UPDATE ON public.bookmakers
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_bookmaker_balance();

-- 5. Harden fn_sync_bookmaker_balance with user_id scoping and deadlock-safe ordering
CREATE OR REPLACE FUNCTION public.fn_sync_bookmaker_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old_delta NUMERIC(14,2);
  v_new_delta NUMERIC(14,2);
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new_delta := CASE
      WHEN NEW.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN NEW.amount
      WHEN NEW.type IN ('withdrawal', 'stake') THEN -NEW.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_new_delta
    WHERE id = NEW.bookmaker_id AND user_id = NEW.user_id;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    v_old_delta := CASE
      WHEN OLD.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN -OLD.amount
      WHEN OLD.type IN ('withdrawal', 'stake') THEN OLD.amount
      ELSE 0
    END;
    UPDATE public.bookmakers
    SET current_balance = current_balance + v_old_delta
    WHERE id = OLD.bookmaker_id AND user_id = OLD.user_id;
    RETURN OLD;

  ELSIF TG_OP = 'UPDATE' THEN
    v_old_delta := CASE
      WHEN OLD.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN -OLD.amount
      WHEN OLD.type IN ('withdrawal', 'stake') THEN OLD.amount
      ELSE 0
    END;
    v_new_delta := CASE
      WHEN NEW.type IN ('deposit', 'payout', 'cashout', 'void_refund') THEN NEW.amount
      WHEN NEW.type IN ('withdrawal', 'stake') THEN -NEW.amount
      ELSE 0
    END;

    IF OLD.bookmaker_id = NEW.bookmaker_id THEN
      UPDATE public.bookmakers
      SET current_balance = current_balance + v_old_delta + v_new_delta
      WHERE id = NEW.bookmaker_id AND user_id = NEW.user_id;
    ELSIF OLD.bookmaker_id < NEW.bookmaker_id THEN
      UPDATE public.bookmakers
      SET current_balance = current_balance + v_old_delta
      WHERE id = OLD.bookmaker_id AND user_id = OLD.user_id;
      UPDATE public.bookmakers
      SET current_balance = current_balance + v_new_delta
      WHERE id = NEW.bookmaker_id AND user_id = NEW.user_id;
    ELSE
      UPDATE public.bookmakers
      SET current_balance = current_balance + v_new_delta
      WHERE id = NEW.bookmaker_id AND user_id = NEW.user_id;
      UPDATE public.bookmakers
      SET current_balance = current_balance + v_old_delta
      WHERE id = OLD.bookmaker_id AND user_id = OLD.user_id;
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

-- 6. Prevent double-redemption in redeem_invite_code & lock down RPC permissions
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

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id) THEN
    RETURN TRUE;
  END IF;

  UPDATE public.invite_codes
  SET used_by = v_user_id,
      used_at = now()
  WHERE code = trim(p_code)
    AND used_by IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profiles (id, display_name)
  VALUES (v_user_id, COALESCE(NULLIF(trim(p_display_name), ''), 'Jugador'));

  INSERT INTO public.bookmakers (user_id, name, sort_order)
  VALUES
    (v_user_id, 'BetPlay', 1),
    (v_user_id, 'RushBet', 2),
    (v_user_id, 'Betano', 3)
  ON CONFLICT (user_id, name) DO NOTHING;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_invite_code(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invite_code(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_wallet_summary(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_wallet_summary(TIMESTAMPTZ) TO authenticated;

REVOKE ALL ON FUNCTION public.get_performance_metrics(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_performance_metrics(TIMESTAMPTZ) TO authenticated;

REVOKE ALL ON FUNCTION public.get_monthly_evolution(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_monthly_evolution(TIMESTAMPTZ) TO authenticated;
