BEGIN;

ALTER TABLE public.server_invites DROP CONSTRAINT IF EXISTS server_invites_code_check;
UPDATE public.server_invites SET code = lower(code) WHERE code <> lower(code);
ALTER TABLE public.server_invites
  ADD CONSTRAINT server_invites_code_check
  CHECK (code ~ '^[a-z0-9][a-z0-9_-]{2,31}$');

DROP POLICY IF EXISTS server_invites_manage ON public.server_invites;
DROP POLICY IF EXISTS server_invites_manager_read ON public.server_invites;
CREATE POLICY server_invites_manager_read ON public.server_invites
  FOR SELECT TO authenticated
  USING (public.skool_has_server_permission_for('create_invites', server_id));

DROP FUNCTION IF EXISTS public.skool_create_server_invite(UUID, INTEGER, INTEGER);
CREATE OR REPLACE FUNCTION public.skool_create_server_invite(
  p_server_id UUID,
  p_expires_in_hours INTEGER DEFAULT 168,
  p_max_uses INTEGER DEFAULT NULL,
  p_custom_code TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_code TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF NOT public.skool_is_server_member(p_server_id, auth.uid()) THEN
    RAISE EXCEPTION 'You must be a member of this server to create an invite.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'This account cannot create invites.';
  END IF;
  IF p_expires_in_hours IS NOT NULL
    AND (p_expires_in_hours < 1 OR p_expires_in_hours > 8760)
  THEN
    RAISE EXCEPTION 'Invite expiration must be between 1 hour and 1 year.';
  END IF;
  IF p_max_uses IS NOT NULL AND p_max_uses < 1 THEN
    RAISE EXCEPTION 'Maximum uses must be at least 1.';
  END IF;

  IF nullif(btrim(p_custom_code), '') IS NOT NULL THEN
    new_code := lower(btrim(p_custom_code));
    IF new_code !~ '^[a-z0-9][a-z0-9_-]{2,31}$' THEN
      RAISE EXCEPTION 'Custom invite codes must be 3–32 characters and use only letters, numbers, hyphens, or underscores.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.server_invites WHERE code = new_code) THEN
      RAISE EXCEPTION 'That custom invite link is already taken.';
    END IF;
  ELSE
    LOOP
      new_code := substr(replace(pg_catalog.gen_random_uuid()::TEXT, '-', ''), 1, 12);
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.server_invites WHERE code = new_code);
    END LOOP;
  END IF;

  INSERT INTO public.server_invites (code, server_id, created_by, max_uses, expires_at)
  VALUES (
    new_code,
    p_server_id,
    auth.uid(),
    p_max_uses,
    CASE
      WHEN p_expires_in_hours IS NULL THEN NULL
      ELSE NOW() + make_interval(hours => p_expires_in_hours)
    END
  );
  RETURN new_code;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'That custom invite link is already taken.';
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_update_server_invite(
  p_server_id UUID,
  p_old_code TEXT,
  p_new_code TEXT,
  p_expires_in_hours INTEGER DEFAULT -1
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE clean_code TEXT := lower(btrim(p_new_code));
BEGIN
  IF NOT public.skool_has_server_permission_for('create_invites', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage invites for this server.';
  END IF;
  IF clean_code !~ '^[a-z0-9][a-z0-9_-]{2,31}$' THEN
    RAISE EXCEPTION 'Custom invite codes must be 3–32 characters and use only letters, numbers, hyphens, or underscores.';
  END IF;
  IF p_expires_in_hours IS NOT NULL
    AND p_expires_in_hours <> -1
    AND (p_expires_in_hours < 1 OR p_expires_in_hours > 8760)
  THEN
    RAISE EXCEPTION 'Invite expiration must be between 1 hour and 1 year.';
  END IF;
  IF clean_code <> lower(p_old_code)
    AND EXISTS (SELECT 1 FROM public.server_invites WHERE code = clean_code)
  THEN
    RAISE EXCEPTION 'That custom invite link is already taken.';
  END IF;

  UPDATE public.server_invites
  SET code = clean_code,
      expires_at = CASE
        WHEN p_expires_in_hours = -1 THEN expires_at
        WHEN p_expires_in_hours IS NULL THEN NULL
        ELSE NOW() + make_interval(hours => p_expires_in_hours)
      END
  WHERE server_id = p_server_id AND code = lower(p_old_code);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite not found.';
  END IF;
  RETURN clean_code;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'That custom invite link is already taken.';
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_delete_server_invite(
  p_server_id UUID,
  p_code TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('create_invites', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage invites for this server.';
  END IF;
  DELETE FROM public.server_invites
  WHERE server_id = p_server_id AND code = lower(p_code);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite not found.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_preview_server_invite(p_code TEXT)
RETURNS TABLE(code TEXT, server_id UUID, server_name TEXT, icon_color TEXT, member_count BIGINT, expires_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT i.code, s.id, s.name, s.icon_color, count(m.user_id), i.expires_at
  FROM public.server_invites i
  JOIN public.servers s ON s.id = i.server_id
  LEFT JOIN public.server_members m ON m.server_id = s.id
  WHERE i.code = lower(p_code)
    AND NOT i.revoked
    AND (i.expires_at IS NULL OR i.expires_at > NOW())
    AND (i.max_uses IS NULL OR i.uses < i.max_uses)
  GROUP BY i.code, s.id, s.name, s.icon_color, i.expires_at;
$$;

CREATE OR REPLACE FUNCTION public.skool_join_server_invite(p_code TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE invite_row public.server_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  SELECT * INTO invite_row
  FROM public.server_invites
  WHERE code = lower(p_code)
  FOR UPDATE;
  IF NOT FOUND OR invite_row.revoked OR (invite_row.expires_at IS NOT NULL AND invite_row.expires_at <= NOW())
    OR (invite_row.max_uses IS NOT NULL AND invite_row.uses >= invite_row.max_uses)
  THEN RAISE EXCEPTION 'This invite is invalid or expired.'; END IF;
  INSERT INTO public.server_members (server_id, user_id)
  VALUES (invite_row.server_id, auth.uid())
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    UPDATE public.server_invites SET uses = uses + 1 WHERE code = invite_row.code;
  END IF;
  RETURN invite_row.server_id;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_update_server_invite(UUID, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_delete_server_invite(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_update_server_invite(UUID, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_delete_server_invite(UUID, TEXT) TO authenticated;

COMMIT;
