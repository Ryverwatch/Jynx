-- Permanently delete the signed-in Supabase Auth account.
-- Deleting auth.users cascades to linked identities, profiles, messages, and bans.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_delete_own_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  DELETE FROM auth.users
  WHERE id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_delete_own_account() TO authenticated;

COMMIT;
