-- COTA + NBA Analytics Integration: Phase 1.2
-- Append-only bet receipt attachments and private Supabase Storage bucket.

-- 1. Append-only attachments table (1:N with bets, prevents overwriting existing receipts)
CREATE TABLE IF NOT EXISTS public.bet_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id UUID NOT NULL REFERENCES public.bets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
  ocr_payload JSONB,
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'validated', 'mismatch')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bet_attachments_bet_id
  ON public.bet_attachments (bet_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bet_attachments_user_id
  ON public.bet_attachments (user_id, created_at DESC);

ALTER TABLE public.bet_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bet_attachments_select_own ON public.bet_attachments;
CREATE POLICY bet_attachments_select_own
  ON public.bet_attachments
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS bet_attachments_insert_own ON public.bet_attachments;
CREATE POLICY bet_attachments_insert_own
  ON public.bet_attachments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bets b
      WHERE b.id = bet_id AND b.user_id = auth.uid()
    )
  );

-- 2. Private Supabase Storage bucket for bet receipts
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'bet-receipts',
  'bet-receipts',
  FALSE,
  5242880, -- 5 MB
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS bet_receipts_select_own ON storage.objects;
CREATE POLICY bet_receipts_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'bet-receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS bet_receipts_insert_own ON storage.objects;
CREATE POLICY bet_receipts_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'bet-receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
