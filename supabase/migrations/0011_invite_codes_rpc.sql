-- COTA Invite Code Generation & Case-Insensitive Validation/Redemption (v1.4.9)

-- 1. Case-insensitive validate_invite_code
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
    WHERE UPPER(code) = UPPER(trim(p_code))
      AND used_by IS NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_invite_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_invite_code(TEXT) TO anon, authenticated;

-- 2. Case-insensitive redeem_invite_code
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
  WHERE UPPER(code) = UPPER(trim(p_code))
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

-- 3. RPC: create_invite_code (allows authenticated user up to 5 active unused codes)
CREATE OR REPLACE FUNCTION public.create_invite_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_unused_count INTEGER;
  v_new_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COUNT(*)
  INTO v_unused_count
  FROM public.invite_codes
  WHERE created_by = v_user_id
    AND used_by IS NULL;

  IF v_unused_count >= 5 THEN
    RAISE EXCEPTION 'Ya tienes 5 códigos sin usar disponibles';
  END IF;

  v_new_code := 'COTA-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.invite_codes (code, created_by)
  VALUES (v_new_code, v_user_id);

  RETURN v_new_code;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invite_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_invite_code() TO authenticated;

-- 4. Seed 3 initial invite codes for existing users who have 0 unused codes
DO $$
DECLARE
  v_uid UUID;
  i INTEGER;
BEGIN
  FOR v_uid IN SELECT id FROM auth.users LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.invite_codes
      WHERE created_by = v_uid AND used_by IS NULL
    ) THEN
      FOR i IN 1..3 LOOP
        INSERT INTO public.invite_codes (code, created_by)
        VALUES (
          'COTA-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
          v_uid
        )
        ON CONFLICT (code) DO NOTHING;
      END LOOP;
    END IF;
  END LOOP;
END;
$$;
