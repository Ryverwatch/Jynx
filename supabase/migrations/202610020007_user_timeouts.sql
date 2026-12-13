-- Discord-style owner timeouts with database-enforced message blocking.
BEGIN;

CREATE TABLE IF NOT EXISTS public.timeouts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  timed_out_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.timeouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS timeouts_read ON public.timeouts;
CREATE POLICY timeouts_read ON public.timeouts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.skool_is_owner());

REVOKE ALL ON public.timeouts FROM anon, authenticated;
GRANT SELECT ON public.timeouts TO authenticated;

CREATE OR REPLACE FUNCTION public.skool_is_timed_out()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.timeouts
    WHERE user_id = auth.uid()
      AND expires_at > now()
  );
$$;

CREATE OR REPLACE FUNCTION public.skool_timeout_user(p_username text, p_duration_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
BEGIN
  IF NOT public.skool_is_owner() THEN
    RAISE EXCEPTION 'Only owners can timeout members.';
  END IF;

  IF p_duration_seconds < 10 OR p_duration_seconds > 2419200 THEN
    RAISE EXCEPTION 'Timeout duration must be between 10 seconds and 28 days.';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE lower(username) = lower(ltrim(btrim(p_username), '@'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Username not found.';
  END IF;
  IF v_target.id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot timeout yourself.';
  END IF;
  IF coalesce(v_target.is_owner, false) THEN
    RAISE EXCEPTION 'Owners cannot be timed out.';
  END IF;

  INSERT INTO public.timeouts(user_id, expires_at, timed_out_by, created_at)
  VALUES (
    v_target.id,
    now() + make_interval(secs => p_duration_seconds),
    auth.uid(),
    now()
  )
  ON CONFLICT (user_id) DO UPDATE
  SET expires_at = EXCLUDED.expires_at,
      timed_out_by = EXCLUDED.timed_out_by,
      created_at = EXCLUDED.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_clear_timeout(p_username text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_id uuid;
BEGIN
  IF NOT public.skool_is_owner() THEN
    RAISE EXCEPTION 'Only owners can remove timeouts.';
  END IF;

  SELECT id INTO v_target_id
  FROM public.profiles
  WHERE lower(username) = lower(ltrim(btrim(p_username), '@'));

  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'Username not found.';
  END IF;

  DELETE FROM public.timeouts WHERE user_id = v_target_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.skool_is_timed_out(),
  public.skool_timeout_user(text, integer),
  public.skool_clear_timeout(text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.skool_is_timed_out(),
  public.skool_timeout_user(text, integer),
  public.skool_clear_timeout(text)
TO authenticated;

DROP POLICY IF EXISTS skool_timeout_message_insert ON public.messages;
CREATE POLICY skool_timeout_message_insert ON public.messages
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.skool_is_timed_out());

DROP POLICY IF EXISTS skool_timeout_message_update ON public.messages;
CREATE POLICY skool_timeout_message_update ON public.messages
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.skool_is_timed_out())
  WITH CHECK (NOT public.skool_is_timed_out());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'timeouts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.timeouts;
  END IF;
END
$$;

COMMIT;
