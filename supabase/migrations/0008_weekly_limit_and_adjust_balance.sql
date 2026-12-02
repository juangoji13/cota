-- COTA Weekly Loss Limit & Quick Bookmaker Balance Adjustment (v1.3.0)

-- 1. Add weekly_loss_limit to profiles (0 = disabled)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS weekly_loss_limit NUMERIC(14,2) NOT NULL DEFAULT 0;

-- 2. RPC: adjust_bookmaker_balance
-- Reconciles bookmaker current_balance to an exact target balance
-- by recording the difference as a deposit or withdrawal transaction.
CREATE OR REPLACE FUNCTION public.adjust_bookmaker_balance(
  p_bookmaker_id UUID,
  p_target_balance NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_current NUMERIC(14,2);
  v_delta NUMERIC(14,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_target_balance < 0 THEN
    RAISE EXCEPTION 'Target balance cannot be negative';
  END IF;

  SELECT current_balance
  INTO v_current
  FROM public.bookmakers
  WHERE id = p_bookmaker_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid bookmaker';
  END IF;

  v_delta := ROUND(p_target_balance - v_current, 2);

  IF v_delta > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, type, amount)
    VALUES (v_user_id, p_bookmaker_id, 'deposit', v_delta);
  ELSIF v_delta < 0 THEN
    INSERT INTO public.wallet_transactions (user_id, bookmaker_id, type, amount)
    VALUES (v_user_id, p_bookmaker_id, 'withdrawal', ABS(v_delta));
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_bookmaker_balance(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_bookmaker_balance(UUID, NUMERIC) TO authenticated;
