-- COTA + NBA Analytics Integration: Phase 1.1
-- Prediction drafts, idempotency, analytics snapshots, and isolated nba_analytics schema.

-- 1. Isolated schema for NBA Analytics Python engine
CREATE SCHEMA IF NOT EXISTS nba_analytics;

-- 2. Extend public.bets additively for forecast vs executed lifecycle
ALTER TABLE public.bets
  DROP CONSTRAINT IF EXISTS bets_status_check;

ALTER TABLE public.bets
  ADD CONSTRAINT bets_status_check
  CHECK (status IN ('draft', 'pending', 'live', 'won', 'lost', 'cashout', 'void', 'cancelled'));

ALTER TABLE public.bets
  ALTER COLUMN bookmaker_id DROP NOT NULL;

ALTER TABLE public.bets
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'scanner', 'nba_analytics')),
  ADD COLUMN IF NOT EXISTS external_reference TEXT,
  ADD COLUMN IF NOT EXISTS execution_status TEXT NOT NULL DEFAULT 'executed'
    CHECK (execution_status IN ('draft', 'executed', 'voided')),
  ADD COLUMN IF NOT EXISTS prediction_status TEXT
    CHECK (prediction_status IN ('active', 'converted', 'discarded', 'expired'));

ALTER TABLE public.bets
  DROP CONSTRAINT IF EXISTS bets_executed_requires_bookmaker;

ALTER TABLE public.bets
  ADD CONSTRAINT bets_executed_requires_bookmaker
  CHECK (execution_status = 'draft' OR bookmaker_id IS NOT NULL);

-- Idempotency key: prevent duplicate prediction imports per user/source
CREATE UNIQUE INDEX IF NOT EXISTS idx_bets_external_ref_unique
  ON public.bets (user_id, source, external_reference)
  WHERE external_reference IS NOT NULL;

-- Fast lookup for draft predictions tab in Cota
CREATE INDEX IF NOT EXISTS idx_bets_drafts_user
  ON public.bets (user_id, placed_at DESC)
  WHERE execution_status = 'draft';

-- 3. Extend public.bet_legs with optional NBA Analytics identifiers & odds metadata
ALTER TABLE public.bet_legs
  ADD COLUMN IF NOT EXISTS selection_label TEXT,
  ADD COLUMN IF NOT EXISTS player_id TEXT,
  ADD COLUMN IF NOT EXISTS team_id TEXT,
  ADD COLUMN IF NOT EXISTS odds_source TEXT,
  ADD COLUMN IF NOT EXISTS odds_timestamp TIMESTAMPTZ;

-- 4. Satellite table for analytical metadata (1:1 with bets, zero impact on Cota polling/shared bets)
CREATE TABLE IF NOT EXISTS public.prediction_snapshots (
  bet_id UUID PRIMARY KEY REFERENCES public.bets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  analysis_reference TEXT,
  prediction_model_version TEXT,
  estimated_probability NUMERIC(5,4) CHECK (estimated_probability IS NULL OR (estimated_probability >= 0 AND estimated_probability <= 1)),
  fair_odds NUMERIC(10,4) CHECK (fair_odds IS NULL OR fair_odds >= 1),
  expected_value NUMERIC(10,4),
  suggested_stake NUMERIC(14,2) CHECK (suggested_stake IS NULL OR suggested_stake >= 0),
  injury_context JSONB,
  analysis_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prediction_snapshots_user
  ON public.prediction_snapshots (user_id, created_at DESC);

ALTER TABLE public.prediction_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prediction_snapshots_all_own ON public.prediction_snapshots;
CREATE POLICY prediction_snapshots_all_own
  ON public.prediction_snapshots
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_id AND b.user_id = auth.uid()
    )
  );

-- 5. Integration error & event log
CREATE TABLE IF NOT EXISTS public.integration_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL,
  external_reference TEXT,
  status TEXT NOT NULL,
  error_message TEXT,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_integration_logs_user_created
  ON public.integration_logs (user_id, created_at DESC);

ALTER TABLE public.integration_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_logs_select_own ON public.integration_logs;
CREATE POLICY integration_logs_select_own
  ON public.integration_logs
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());
