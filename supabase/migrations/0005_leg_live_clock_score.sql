-- Add live match clock and score display fields to bet_legs
ALTER TABLE public.bet_legs
  ADD COLUMN IF NOT EXISTS match_clock TEXT,
  ADD COLUMN IF NOT EXISTS match_score TEXT;
