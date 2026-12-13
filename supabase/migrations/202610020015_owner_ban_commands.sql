-- Run this entire block in the Supabase SQL Editor to enable owner-only
-- /ban and /unban commands without requiring a report.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_ban_user(
  p_username text,
  p_reason text DEFAULT 'Banned directly by an owner.'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
  v_reason text := coalesce(nullif(btrim(p_reason), ''), 'Banned directly by an owner.');
BEGIN
  IF NOT public.skool_is_owner() THEN
    RAISE EXCEPTION 'Only owners can ban members.';
  END IF;

  IF char_length(v_reason) > 2000 THEN
    RAISE EXCEPTION 'The ban reason must be 2000 characters or fewer.';
  END IF;

  SELECT *
  INTO v_target
  FROM public.profiles
  WHERE lower(username) = lower(ltrim(btrim(p_username), '@'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.';
  END IF;
  IF coalesce(v_target.is_owner, false) THEN
    RAISE EXCEPTION 'Owners cannot be banned.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bans WHERE user_id = v_target.id) THEN
    RAISE EXCEPTION 'This user is already banned.';
  END IF;

  INSERT INTO public.bans(user_id, reason, banned_by)
  VALUES (v_target.id, v_reason, auth.uid());

  RETURN v_target.username;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_unban_user(p_username text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
BEGIN
  IF NOT public.skool_is_owner() THEN
    RAISE EXCEPTION 'Only owners can unban members.';
  END IF;

  SELECT *
  INTO v_target
  FROM public.profiles
  WHERE lower(username) = lower(ltrim(btrim(p_username), '@'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  DELETE FROM public.bans WHERE user_id = v_target.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This user is not banned.';
  END IF;

  RETURN v_target.username;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_ban_user(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_unban_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_ban_user(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_unban_user(text) TO authenticated;

COMMIT;
