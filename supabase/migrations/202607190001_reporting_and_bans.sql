-- Run in the Supabase SQL Editor after the existing SKOOLchat setup.
BEGIN;

CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reporter_username text NOT NULL,
  target_username text NOT NULL,
  category text NOT NULL CHECK (category IN ('Harassment or bullying', 'Hate speech', 'Spam or scams', 'Inappropriate content', 'Other')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 2000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS reports_one_pending_per_person
  ON public.reports(reporter_id, target_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.bans (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  banned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bans ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.skool_is_banned()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.skool_is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_owner = true)
    AND NOT public.skool_is_banned();
$$;
CREATE OR REPLACE FUNCTION public.skool_is_moderator()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND (coalesce(is_admin, false) OR coalesce(is_owner, false))
  ) AND NOT public.skool_is_banned();
$$;
REVOKE ALL ON FUNCTION public.skool_is_banned(), public.skool_is_owner(), public.skool_is_moderator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_is_banned(), public.skool_is_owner(), public.skool_is_moderator() TO authenticated;

CREATE OR REPLACE FUNCTION public.skool_delete_own_account()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  DELETE FROM auth.users WHERE id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found.';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.skool_delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_delete_own_account() TO authenticated;

DROP POLICY IF EXISTS reports_read ON public.reports;
CREATE POLICY reports_read ON public.reports FOR SELECT TO authenticated
  USING (public.skool_is_owner() OR (reporter_id = auth.uid() AND NOT public.skool_is_banned()));
DROP POLICY IF EXISTS bans_read ON public.bans;
CREATE POLICY bans_read ON public.bans FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.skool_is_owner());
REVOKE ALL ON public.reports, public.bans FROM anon, authenticated;
GRANT SELECT ON public.reports, public.bans TO authenticated;

CREATE OR REPLACE FUNCTION public.skool_get_banned_user_ids()
RETURNS TABLE(user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT bans.user_id FROM public.bans AS bans;
$$;
REVOKE ALL ON FUNCTION public.skool_get_banned_user_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_get_banned_user_ids() TO authenticated;

DROP POLICY IF EXISTS app_config_admin_write ON public.app_config;
CREATE POLICY app_config_admin_write ON public.app_config FOR ALL TO authenticated
  USING (public.skool_is_moderator()) WITH CHECK (public.skool_is_moderator());

-- Prevent clients from promoting themselves or changing protected roles.
CREATE OR REPLACE FUNCTION public.skool_guard_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      IF coalesce(NEW.is_admin, false) OR coalesce(NEW.is_owner, false) THEN
        RAISE EXCEPTION 'Roles can only be assigned by an owner.';
      END IF;
    ELSE
      IF NEW.is_owner IS DISTINCT FROM OLD.is_owner THEN
        RAISE EXCEPTION 'Owner status can only be changed in the database.';
      END IF;
      IF NEW.is_admin IS DISTINCT FROM OLD.is_admin AND NOT public.skool_is_owner() THEN
        RAISE EXCEPTION 'Only owners can change admin status.';
      END IF;
      IF OLD.is_owner AND NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Owner roles are protected.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_guard_roles ON public.profiles;
CREATE TRIGGER skool_guard_roles BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.skool_guard_roles();

CREATE OR REPLACE FUNCTION public.skool_set_admin(p_user_id uuid, p_is_admin boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.skool_is_owner() THEN RAISE EXCEPTION 'Only owners can change admin status.'; END IF;
  UPDATE public.profiles SET is_admin = p_is_admin WHERE id = p_user_id AND NOT coalesce(is_owner, false);
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found or owner role is protected.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_submit_report(p_username text, p_category text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reporter public.profiles%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR public.skool_is_banned() THEN RAISE EXCEPTION 'You cannot submit reports.'; END IF;
  SELECT * INTO v_reporter FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found.'; END IF;
  SELECT * INTO v_target FROM public.profiles
    WHERE lower(username) = lower(ltrim(btrim(p_username), '@')) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Username not found.'; END IF;
  IF v_target.is_owner THEN RAISE EXCEPTION 'Owners cannot be reported, even by other owners.'; END IF;
  IF v_target.id = auth.uid() THEN RAISE EXCEPTION 'You cannot report yourself.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bans WHERE user_id = v_target.id) THEN RAISE EXCEPTION 'This user is already banned.'; END IF;
  IF EXISTS (SELECT 1 FROM public.reports WHERE reporter_id = auth.uid() AND target_id = v_target.id AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a pending report for this user.';
  END IF;
  INSERT INTO public.reports(reporter_id, target_id, reporter_username, target_username, category, reason)
    VALUES (auth.uid(), v_target.id, v_reporter.username, v_target.username, p_category, btrim(p_reason)) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_review_report(p_report_id uuid, p_accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_report public.reports%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_target_id uuid;
BEGIN
  IF NOT public.skool_is_owner() THEN RAISE EXCEPTION 'Only owners can review ban reports.'; END IF;
  SELECT target_id INTO v_target_id FROM public.reports WHERE id = p_report_id;
  -- Lock the target first: role changes and concurrent reviews cannot bypass owner protection.
  SELECT * INTO v_target FROM public.profiles WHERE id = v_target_id FOR UPDATE;
  SELECT * INTO v_report FROM public.reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND OR v_report.status <> 'pending' THEN RAISE EXCEPTION 'This report is no longer pending.'; END IF;
  IF p_accept THEN
    IF v_target.id IS NULL THEN RAISE EXCEPTION 'This user no longer exists. Decline this request instead.'; END IF;
    IF v_target.is_owner THEN RAISE EXCEPTION 'Owners cannot be banned. Decline this request instead.'; END IF;
    INSERT INTO public.bans(user_id, reason, banned_by)
      VALUES (v_target.id, v_report.category || ': ' || v_report.reason, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  UPDATE public.reports SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
    reviewed_at = now(), reviewed_by = auth.uid() WHERE id = p_report_id;
END;
$$;
REVOKE ALL ON FUNCTION public.skool_set_admin(uuid, boolean), public.skool_submit_report(text, text, text), public.skool_review_report(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_set_admin(uuid, boolean), public.skool_submit_report(text, text, text), public.skool_review_report(uuid, boolean) TO authenticated;

-- Restrictive policies apply even when existing permissive policies grant access.
DROP POLICY IF EXISTS skool_ban_gate ON public.messages;
CREATE POLICY skool_ban_gate ON public.messages AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.skool_is_banned()) WITH CHECK (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_gate ON public.channels;
CREATE POLICY skool_ban_gate ON public.channels AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.skool_is_banned()) WITH CHECK (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_insert ON public.profiles;
CREATE POLICY skool_ban_insert ON public.profiles AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_update ON public.profiles;
CREATE POLICY skool_ban_update ON public.profiles AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.skool_is_banned()) WITH CHECK (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_delete ON public.profiles;
CREATE POLICY skool_ban_delete ON public.profiles AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_gate ON public.app_config;
CREATE POLICY skool_ban_gate ON public.app_config AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.skool_is_banned()) WITH CHECK (NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_upload ON storage.objects;
CREATE POLICY skool_ban_upload ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'avatars' OR NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_update ON storage.objects;
CREATE POLICY skool_ban_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'avatars' OR NOT public.skool_is_banned())
  WITH CHECK (bucket_id <> 'avatars' OR NOT public.skool_is_banned());
DROP POLICY IF EXISTS skool_ban_delete ON storage.objects;
CREATE POLICY skool_ban_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'avatars' OR NOT public.skool_is_banned());

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'reports') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.reports;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'bans') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bans;
  END IF;
END $$;

-- Requested admin promotion: only the existing @there account; owners stay owners.
UPDATE public.profiles SET is_admin = true
  WHERE lower(username) = 'there' AND NOT coalesce(is_owner, false);

COMMIT;
