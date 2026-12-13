-- Granular server permissions and opt-in public server discovery.
BEGIN;

ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS create_invites BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS manage_roles BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS manage_server BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''
  CHECK (char_length(description) <= 300);
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS discoverable BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS discovery_tags TEXT[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(discovery_tags) <= 5);
CREATE INDEX IF NOT EXISTS servers_discoverable_idx ON public.servers(discoverable) WHERE discoverable = TRUE;

CREATE OR REPLACE FUNCTION public.skool_has_server_permission_for(p_permission TEXT, p_server_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.skool_is_server_member(p_server_id)
    AND (
      EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = auth.uid())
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
            WHEN 'create_invites' THEN r.create_invites
            WHEN 'manage_roles' THEN r.manage_roles
            WHEN 'manage_server' THEN r.manage_server
            ELSE FALSE
          END
      )
    );
$$;

DROP POLICY IF EXISTS roles_server_write ON public.roles;
CREATE POLICY roles_server_write ON public.roles FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('manage_roles', server_id))
  WITH CHECK (public.skool_has_server_permission_for('manage_roles', server_id));

CREATE OR REPLACE FUNCTION public.skool_protect_default_role()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.is_default THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'The @everyone role cannot be deleted.'; END IF;
    IF NOT NEW.is_default OR NEW.server_id <> OLD.server_id OR NEW.name <> OLD.name THEN
      RAISE EXCEPTION 'The @everyone role identity cannot be changed.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_protect_default_role ON public.roles;
CREATE TRIGGER skool_protect_default_role
  BEFORE UPDATE OR DELETE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION public.skool_protect_default_role();

DROP POLICY IF EXISTS user_roles_server_write ON public.user_roles;
CREATE POLICY user_roles_server_write ON public.user_roles FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id AND public.skool_has_server_permission_for('manage_roles', r.server_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id
        AND public.skool_has_server_permission_for('manage_roles', r.server_id)
        AND public.skool_is_server_member(r.server_id, user_id)
    )
  );

DROP POLICY IF EXISTS server_invites_manage ON public.server_invites;
CREATE POLICY server_invites_manage ON public.server_invites FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('create_invites', server_id))
  WITH CHECK (public.skool_has_server_permission_for('create_invites', server_id));

CREATE OR REPLACE FUNCTION public.skool_create_server_invite(
  p_server_id UUID,
  p_expires_in_hours INTEGER DEFAULT 168,
  p_max_uses INTEGER DEFAULT NULL
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE new_code TEXT;
BEGIN
  IF NOT public.skool_has_server_permission_for('create_invites', p_server_id) THEN RAISE EXCEPTION 'You cannot create invites for this server.'; END IF;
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

CREATE OR REPLACE FUNCTION public.skool_update_server_settings(
  p_server_id UUID,
  p_name TEXT,
  p_description TEXT,
  p_discoverable BOOLEAN,
  p_discovery_tags TEXT[]
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  clean_name TEXT := btrim(p_name);
  clean_description TEXT := btrim(COALESCE(p_description, ''));
  clean_tags TEXT[];
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN RAISE EXCEPTION 'You cannot manage this server.'; END IF;
  IF char_length(clean_name) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Server names must be 1 to 60 characters.'; END IF;
  IF char_length(clean_description) > 300 THEN RAISE EXCEPTION 'Server descriptions must be 300 characters or fewer.'; END IF;
  SELECT COALESCE(array_agg(DISTINCT lower(btrim(tag))) FILTER (WHERE btrim(tag) <> ''), '{}')
  INTO clean_tags
  FROM unnest(COALESCE(p_discovery_tags, '{}')) tag;
  IF cardinality(clean_tags) > 5 THEN RAISE EXCEPTION 'Servers can have up to 5 discovery tags.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(clean_tags) tag WHERE char_length(tag) > 24) THEN
    RAISE EXCEPTION 'Discovery tags must be 24 characters or fewer.';
  END IF;
  UPDATE public.servers
  SET name = clean_name,
      description = clean_description,
      discoverable = COALESCE(p_discoverable, FALSE),
      discovery_tags = clean_tags
  WHERE id = p_server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_discover_servers(p_search TEXT DEFAULT '')
RETURNS TABLE(
  id UUID,
  name TEXT,
  description TEXT,
  icon_color TEXT,
  discovery_tags TEXT[],
  member_count BIGINT,
  joined BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    s.id,
    s.name,
    s.description,
    s.icon_color,
    s.discovery_tags,
    count(m.user_id),
    public.skool_is_server_member(s.id)
  FROM public.servers s
  LEFT JOIN public.server_members m ON m.server_id = s.id
  WHERE s.discoverable
    AND (
      btrim(COALESCE(p_search, '')) = ''
      OR s.name ILIKE '%' || btrim(p_search) || '%'
      OR s.description ILIKE '%' || btrim(p_search) || '%'
      OR array_to_string(s.discovery_tags, ' ') ILIKE '%' || btrim(p_search) || '%'
    )
  GROUP BY s.id, s.name, s.description, s.icon_color, s.discovery_tags, s.created_at
  ORDER BY count(m.user_id) DESC, s.created_at DESC
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.skool_join_discovered_server(p_server_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND discoverable) THEN
    RAISE EXCEPTION 'This server is not available in Discovery.';
  END IF;
  INSERT INTO public.server_members (server_id, user_id)
  VALUES (p_server_id, auth.uid())
  ON CONFLICT DO NOTHING;
  RETURN p_server_id;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_update_server_settings(UUID, TEXT, TEXT, BOOLEAN, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_discover_servers(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_join_discovered_server(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_update_server_settings(UUID, TEXT, TEXT, BOOLEAN, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_discover_servers(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_join_discovered_server(UUID) TO authenticated;

COMMIT;
