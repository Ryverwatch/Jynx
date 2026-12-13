-- Expose only banned user IDs so authenticated members can render profile badges.
-- Ban reasons and moderation details remain protected by RLS.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_get_banned_user_ids()
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT bans.user_id
  FROM public.bans AS bans;
$$;

REVOKE ALL ON FUNCTION public.skool_get_banned_user_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_get_banned_user_ids() TO authenticated;

COMMIT;
