-- Allow username/password sign-in without an Edge Function.
-- The Auth email is returned only when the supplied password is correct.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.skool_username_login_credentials(
  p_username TEXT,
  p_password TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_username TEXT := lower(ltrim(btrim(p_username), '@'));
  account_email TEXT;
  password_hash TEXT;
BEGIN
  IF clean_username !~ '^[a-z0-9_!]{3,20}$'
    OR p_password IS NULL
    OR char_length(p_password) < 1
    OR char_length(p_password) > 72
  THEN
    RETURN NULL;
  END IF;

  SELECT auth_user.email::TEXT, auth_user.encrypted_password
  INTO account_email, password_hash
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.username = clean_username
  LIMIT 1;

  IF account_email IS NULL
    OR password_hash IS NULL
    OR extensions.crypt(p_password, password_hash) <> password_hash
  THEN
    RETURN NULL;
  END IF;

  RETURN account_email;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) TO anon;

COMMIT;
