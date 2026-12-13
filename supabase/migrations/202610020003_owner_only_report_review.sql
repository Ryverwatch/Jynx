-- Restrict report visibility and review actions to owners.
-- Run after 202610020001_admin_report_review.sql on existing projects.
BEGIN;

DROP POLICY IF EXISTS reports_read ON public.reports;
CREATE POLICY reports_read ON public.reports FOR SELECT TO authenticated
  USING (public.skool_is_owner() OR (reporter_id = auth.uid() AND NOT public.skool_is_banned()));

DROP POLICY IF EXISTS bans_read ON public.bans;
CREATE POLICY bans_read ON public.bans FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.skool_is_owner());

CREATE OR REPLACE FUNCTION public.skool_review_report(p_report_id uuid, p_accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_report public.reports%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_target_id uuid;
BEGIN
  IF NOT public.skool_is_owner() THEN
    RAISE EXCEPTION 'Only owners can review ban reports.';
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
