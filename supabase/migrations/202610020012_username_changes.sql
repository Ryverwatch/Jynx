-- Allow every authenticated user to change their own username.
BEGIN;

DROP TRIGGER IF EXISTS skool_guard_username_change
  ON public.profiles;

DROP FUNCTION IF EXISTS public.skool_guard_username_change();
DROP FUNCTION IF EXISTS public.skool_update_owner_username(TEXT);

CREATE OR REPLACE FUNCTION public.skool_update_username(
  p_username TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_username TEXT := lower(btrim(p_username));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  IF clean_username !~ '^[a-z0-9_]{3,20}$' THEN
    RAISE EXCEPTION 'Usernames must use 3 to 20 lowercase letters, numbers, or underscores.';
  END IF;

  UPDATE public.profiles
  SET username = clean_username
  WHERE id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.';
  END IF;

  UPDATE public.messages
  SET username = clean_username
  WHERE user_id = auth.uid();

  IF to_regclass('public.skool_reals') IS NOT NULL THEN
    EXECUTE 'UPDATE public.skool_reals SET username = $1 WHERE user_id = $2'
      USING clean_username, auth.uid();
  END IF;

  IF to_regclass('public.skool_real_comments') IS NOT NULL THEN
    EXECUTE 'UPDATE public.skool_real_comments SET username = $1 WHERE user_id = $2'
      USING clean_username, auth.uid();
  END IF;

  IF to_regclass('public.reports') IS NOT NULL THEN
    EXECUTE 'UPDATE public.reports SET reporter_username = $1 WHERE reporter_id = $2'
      USING clean_username, auth.uid();
    EXECUTE 'UPDATE public.reports SET target_username = $1 WHERE target_id = $2'
      USING clean_username, auth.uid();
  END IF;

  IF to_regclass('public.suggestions') IS NOT NULL THEN
    EXECUTE 'UPDATE public.suggestions SET submitter_username = $1 WHERE submitter_id = $2'
      USING clean_username, auth.uid();
  END IF;

  RETURN clean_username;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Username already taken.';
END;
$$;

REVOKE ALL
  ON FUNCTION public.skool_update_username(TEXT)
  FROM PUBLIC;

GRANT EXECUTE
  ON FUNCTION public.skool_update_username(TEXT)
  TO authenticated;

COMMIT;
