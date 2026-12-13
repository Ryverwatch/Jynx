-- Allow both admins and owners to review reports and issue bans.
-- Run after 202607190001_reporting_and_bans.sql.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_is_moderator()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND (coalesce(is_admin, false) OR coalesce(is_owner, false))
  ) AND NOT public.skool_is_banned();
$$;
REVOKE ALL ON FUNCTION public.skool_is_moderator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_is_moderator() TO authenticated;

DROP POLICY IF EXISTS reports_read ON public.reports;
CREATE POLICY reports_read ON public.reports FOR SELECT TO authenticated
  USING (public.skool_is_moderator() OR (reporter_id = auth.uid() AND NOT public.skool_is_banned()));

DROP POLICY IF EXISTS bans_read ON public.bans;
CREATE POLICY bans_read ON public.bans FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.skool_is_moderator());

DROP POLICY IF EXISTS app_config_admin_write ON public.app_config;
CREATE POLICY app_config_admin_write ON public.app_config FOR ALL TO authenticated
  USING (public.skool_is_moderator()) WITH CHECK (public.skool_is_moderator());

CREATE OR REPLACE FUNCTION public.skool_review_report(p_report_id uuid, p_accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_report public.reports%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_target_id uuid;
BEGIN
  IF NOT public.skool_is_moderator() THEN
    RAISE EXCEPTION 'Only admins and owners can review ban reports.';
  END IF;

  SELECT target_id INTO v_target_id FROM public.reports WHERE id = p_report_id;
  SELECT * INTO v_target FROM public.profiles WHERE id = v_target_id FOR UPDATE;
  SELECT * INTO v_report FROM public.reports WHERE id = p_report_id FOR UPDATE;

  IF NOT FOUND OR v_report.status <> 'pending' THEN
    RAISE EXCEPTION 'This report is no longer pending.';
  END IF;

  IF p_accept THEN
    IF v_target.id IS NULL THEN
      RAISE EXCEPTION 'This user no longer exists. Decline this report instead.';
    END IF;
    IF v_target.is_owner THEN
      RAISE EXCEPTION 'Owners cannot be banned. Decline this report instead.';
    END IF;
    INSERT INTO public.bans(user_id, reason, banned_by)
      VALUES (v_target.id, v_report.category || ': ' || v_report.reason, auth.uid())
      ON CONFLICT (user_id) DO NOTHING;
  END IF;

  UPDATE public.reports
  SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = p_report_id;
END;
$$;
REVOKE ALL ON FUNCTION public.skool_review_report(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_review_report(uuid, boolean) TO authenticated;

COMMIT;
