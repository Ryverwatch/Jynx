-- Allow admins and owners to manage member timeouts.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_timeout_user(p_username text, p_duration_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
BEGIN
  IF NOT public.skool_is_moderator() THEN
    RAISE EXCEPTION 'Only admins and owners can timeout members.';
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
  IF NOT public.skool_is_moderator() THEN
    RAISE EXCEPTION 'Only admins and owners can remove timeouts.';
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
  public.skool_timeout_user(text, integer),
  public.skool_clear_timeout(text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.skool_timeout_user(text, integer),
  public.skool_clear_timeout(text)
TO authenticated;

COMMIT;
