-- Multi-server membership and Discord-style /invite/code links.
BEGIN;

CREATE TABLE IF NOT EXISTS public.servers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  icon_color TEXT NOT NULL DEFAULT '#B3241F' CHECK (icon_color ~ '^#[0-9A-Fa-f]{6}$'),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.servers (id, name, owner_id, icon_color, is_system)
VALUES ('00000000-0000-0000-0000-000000000100', 'SKOOLchat Community', NULL, '#B3241F', TRUE)
ON CONFLICT (id) DO UPDATE SET is_system = TRUE;

CREATE TABLE IF NOT EXISTS public.server_members (
  server_id UUID NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nickname TEXT CHECK (nickname IS NULL OR char_length(nickname) BETWEEN 1 AND 32),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (server_id, user_id)
);

INSERT INTO public.server_members (server_id, user_id)
SELECT '00000000-0000-0000-0000-000000000100', id FROM public.profiles
ON CONFLICT DO NOTHING;

ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES public.servers(id) ON DELETE CASCADE;
UPDATE public.channels SET server_id = '00000000-0000-0000-0000-000000000100' WHERE server_id IS NULL;
ALTER TABLE public.channels ALTER COLUMN server_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS channels_server_position_idx ON public.channels(server_id, position);

ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES public.servers(id) ON DELETE CASCADE;
UPDATE public.roles SET server_id = '00000000-0000-0000-0000-000000000100' WHERE server_id IS NULL;
ALTER TABLE public.roles ALTER COLUMN server_id SET NOT NULL;
DROP INDEX IF EXISTS public.roles_one_default_idx;
CREATE UNIQUE INDEX IF NOT EXISTS roles_one_default_per_server_idx
  ON public.roles(server_id) WHERE is_default = TRUE;

CREATE TABLE IF NOT EXISTS public.server_invites (
  code TEXT PRIMARY KEY CHECK (code ~ '^[A-Za-z0-9_-]{6,32}$'),
  server_id UUID NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS server_invites_server_idx ON public.server_invites(server_id);

ALTER TABLE public.servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_invites ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.skool_is_server_member(p_server_id UUID, p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.server_members
    WHERE server_id = p_server_id AND user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.skool_has_server_permission_for(p_permission TEXT, p_server_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.skool_is_server_member(p_server_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.servers
        WHERE id = p_server_id AND owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND (COALESCE(is_owner, FALSE) OR COALESCE(is_admin, FALSE))
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = auth.uid()
          AND r.server_id = p_server_id
          AND CASE p_permission
            WHEN 'manage_channels' THEN r.manage_channels
            WHEN 'manage_messages' THEN r.manage_messages
            ELSE FALSE
          END
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.skool_add_default_server_membership()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.server_members (server_id, user_id)
  VALUES ('00000000-0000-0000-0000-000000000100', NEW.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_add_default_server_membership ON public.profiles;
CREATE TRIGGER skool_add_default_server_membership
  AFTER INSERT ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.skool_add_default_server_membership();

DROP POLICY IF EXISTS servers_member_read ON public.servers;
CREATE POLICY servers_member_read ON public.servers FOR SELECT TO authenticated
  USING (public.skool_is_server_member(id));
DROP POLICY IF EXISTS server_members_read ON public.server_members;
CREATE POLICY server_members_read ON public.server_members FOR SELECT TO authenticated
  USING (public.skool_is_server_member(server_id));
DROP POLICY IF EXISTS server_invites_manage ON public.server_invites;
CREATE POLICY server_invites_manage ON public.server_invites FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('manage_channels', server_id))
  WITH CHECK (public.skool_has_server_permission_for('manage_channels', server_id));

DROP POLICY IF EXISTS roles_read ON public.roles;
CREATE POLICY roles_read ON public.roles FOR SELECT TO authenticated
  USING (public.skool_is_server_member(server_id));
DROP POLICY IF EXISTS roles_owner_write ON public.roles;
DROP POLICY IF EXISTS roles_server_write ON public.roles;
CREATE POLICY roles_server_write ON public.roles FOR ALL TO authenticated
  USING (NOT is_default AND public.skool_has_server_permission_for('manage_channels', server_id))
  WITH CHECK (NOT is_default AND public.skool_has_server_permission_for('manage_channels', server_id));

DROP POLICY IF EXISTS user_roles_owner_write ON public.user_roles;
DROP POLICY IF EXISTS user_roles_read ON public.user_roles;
CREATE POLICY user_roles_read ON public.user_roles FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id AND public.skool_is_server_member(r.server_id)
    )
  );
DROP POLICY IF EXISTS user_roles_server_write ON public.user_roles;
CREATE POLICY user_roles_server_write ON public.user_roles FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id AND public.skool_has_server_permission_for('manage_channels', r.server_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id
        AND public.skool_has_server_permission_for('manage_channels', r.server_id)
        AND public.skool_is_server_member(r.server_id, user_id)
    )
  );

CREATE OR REPLACE FUNCTION public.skool_channel_permission(p_channel_id TEXT, p_permission TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  channel_row public.channels%ROWTYPE;
  category_row public.channels%ROWTYPE;
  allow_value BOOLEAN;
  override_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR p_permission NOT IN ('view', 'send') THEN RETURN FALSE; END IF;
  SELECT * INTO channel_row FROM public.channels WHERE id = p_channel_id;
  IF NOT FOUND OR NOT public.skool_is_server_member(channel_row.server_id) THEN RETURN FALSE; END IF;
  IF public.skool_has_server_permission_for('manage_channels', channel_row.server_id) THEN RETURN TRUE; END IF;
  IF channel_row.category_id IS NOT NULL THEN SELECT * INTO category_row FROM public.channels WHERE id = channel_row.category_id; END IF;
  IF COALESCE(channel_row.staff_only, FALSE) OR COALESCE(category_row.staff_only, FALSE) THEN RETURN FALSE; END IF;
  IF p_permission = 'send' AND NOT public.skool_channel_permission(p_channel_id, 'view') THEN RETURN FALSE; END IF;

  SELECT
    COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = TRUE), FALSE),
    count(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END)
  INTO allow_value, override_count
  FROM public.channel_permission_overrides o
  JOIN public.roles r ON r.id = o.role_id
  WHERE o.channel_id = p_channel_id
    AND r.server_id = channel_row.server_id
    AND (r.is_default OR EXISTS (
      SELECT 1 FROM public.user_roles ur WHERE ur.role_id = r.id AND ur.user_id = auth.uid()
    ));
  IF override_count > 0 THEN RETURN allow_value; END IF;

  IF channel_row.category_id IS NOT NULL THEN
    SELECT
      COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = TRUE), FALSE),
      count(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END)
    INTO allow_value, override_count
    FROM public.channel_permission_overrides o
    JOIN public.roles r ON r.id = o.role_id
    WHERE o.channel_id = channel_row.category_id
      AND r.server_id = channel_row.server_id
      AND (r.is_default OR EXISTS (
        SELECT 1 FROM public.user_roles ur WHERE ur.role_id = r.id AND ur.user_id = auth.uid()
      ));
    IF override_count > 0 THEN RETURN allow_value; END IF;
  END IF;
  IF p_permission = 'send' AND COALESCE(channel_row.read_only, FALSE) THEN RETURN FALSE; END IF;
  RETURN TRUE;
END;
$$;

DROP POLICY IF EXISTS channels_role_manage ON public.channels;
DROP POLICY IF EXISTS "channels_admin_all" ON public.channels;
CREATE POLICY channels_role_manage ON public.channels FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('manage_channels', server_id))
  WITH CHECK (public.skool_has_server_permission_for('manage_channels', server_id));
DROP POLICY IF EXISTS channel_overrides_read ON public.channel_permission_overrides;
CREATE POLICY channel_overrides_read ON public.channel_permission_overrides FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id AND public.skool_has_server_permission_for('manage_channels', c.server_id)
    )
  );
DROP POLICY IF EXISTS channel_overrides_manage ON public.channel_permission_overrides;
CREATE POLICY channel_overrides_manage ON public.channel_permission_overrides FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id AND public.skool_has_server_permission_for('manage_channels', c.server_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.channels c
      JOIN public.roles r ON r.id = role_id
      WHERE c.id = channel_id
        AND c.server_id = r.server_id
        AND public.skool_has_server_permission_for('manage_channels', c.server_id)
    )
  );

CREATE OR REPLACE FUNCTION public.skool_create_server(p_name TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  clean_name TEXT := btrim(p_name);
  new_server_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF char_length(clean_name) < 1 OR char_length(clean_name) > 60 THEN RAISE EXCEPTION 'Server names must be 1 to 60 characters.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid()) THEN RAISE EXCEPTION 'Complete your profile first.'; END IF;

  INSERT INTO public.servers (name, owner_id)
  VALUES (clean_name, auth.uid())
  RETURNING id INTO new_server_id;
  INSERT INTO public.server_members (server_id, user_id) VALUES (new_server_id, auth.uid());
  INSERT INTO public.roles (name, color, position, is_default, server_id)
  VALUES ('everyone', '#7A7876', -1000, TRUE, new_server_id);
  INSERT INTO public.channels (id, name, description, type, read_only, position, server_id)
  VALUES
    ('server-' || new_server_id::TEXT || '-general', 'general', 'General discussion', 'text', FALSE, 0, new_server_id),
    ('server-' || new_server_id::TEXT || '-voice', 'General', 'General voice', 'voice', FALSE, 1, new_server_id);
  RETURN new_server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_create_server_invite(
  p_server_id UUID,
  p_expires_in_hours INTEGER DEFAULT 168,
  p_max_uses INTEGER DEFAULT NULL
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE new_code TEXT;
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_channels', p_server_id) THEN RAISE EXCEPTION 'You cannot create invites for this server.'; END IF;
  IF p_expires_in_hours IS NOT NULL AND (p_expires_in_hours < 1 OR p_expires_in_hours > 8760) THEN RAISE EXCEPTION 'Invite expiration must be between 1 hour and 1 year.'; END IF;
  LOOP
    new_code := substr(replace(pg_catalog.gen_random_uuid()::TEXT, '-', ''), 1, 12);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.server_invites WHERE code = new_code);
  END LOOP;
  INSERT INTO public.server_invites (code, server_id, created_by, max_uses, expires_at)
  VALUES (new_code, p_server_id, auth.uid(), p_max_uses, CASE WHEN p_expires_in_hours IS NULL THEN NULL ELSE NOW() + make_interval(hours => p_expires_in_hours) END);
  RETURN new_code;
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
  WHERE i.code = p_code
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
  SELECT * INTO invite_row FROM public.server_invites WHERE code = p_code FOR UPDATE;
  IF NOT FOUND OR invite_row.revoked OR (invite_row.expires_at IS NOT NULL AND invite_row.expires_at <= NOW())
    OR (invite_row.max_uses IS NOT NULL AND invite_row.uses >= invite_row.max_uses)
  THEN RAISE EXCEPTION 'This invite is invalid or expired.'; END IF;
  INSERT INTO public.server_members (server_id, user_id) VALUES (invite_row.server_id, auth.uid()) ON CONFLICT DO NOTHING;
  IF FOUND THEN UPDATE public.server_invites SET uses = uses + 1 WHERE code = p_code; END IF;
  RETURN invite_row.server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_leave_server(p_server_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND (owner_id = auth.uid() OR is_system)) THEN
    RAISE EXCEPTION 'The server owner cannot leave this server.';
  END IF;
  DELETE FROM public.server_members WHERE server_id = p_server_id AND user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.skool_is_server_member(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_has_server_permission_for(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_create_server(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_preview_server_invite(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_join_server_invite(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_leave_server(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_is_server_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_has_server_permission_for(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_create_server(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_preview_server_invite(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.skool_join_server_invite(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_leave_server(UUID) TO authenticated;

COMMIT;
