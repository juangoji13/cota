-- Add baseball sport support to bet_legs
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.bet_legs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%sport%';

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.bet_legs DROP CONSTRAINT %I', v_constraint);
  END IF;

  ALTER TABLE public.bet_legs
    ADD CONSTRAINT bet_legs_sport_check
    CHECK (sport IN ('nba', 'football', 'baseball'));
END $$;
