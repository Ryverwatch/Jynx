-- Resolve a username to its private Auth email for the server Edge Function.
-- This helper intentionally remains unavailable to browser roles.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_username_login_email(p_username TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth_user.email::TEXT
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.username = lower(ltrim(btrim(p_username), '@'))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.skool_username_login_email(TEXT) TO service_role;

COMMIT;
