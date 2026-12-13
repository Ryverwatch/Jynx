-- Discord-style server tags and an Administrator role permission.
BEGIN;

ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS administrator BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.servers
  ADD COLUMN IF NOT EXISTS server_tag TEXT
  CHECK (server_tag IS NULL OR server_tag ~ '^[A-Z0-9]{2,4}$');

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS active_server_tag_id UUID
  REFERENCES public.servers(id)
  ON DELETE SET NULL;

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
          AND (
            r.administrator
            OR CASE p_permission
              WHEN 'manage_channels' THEN r.manage_channels
              WHEN 'manage_messages' THEN r.manage_messages
              WHEN 'create_invites' THEN r.create_invites
              WHEN 'manage_roles' THEN r.manage_roles
              WHEN 'manage_server' THEN r.manage_server
              ELSE FALSE
            END
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.skool_guard_active_server_tag()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.active_server_tag_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.server_members m
      JOIN public.servers s ON s.id = m.server_id
      WHERE m.user_id = NEW.id
        AND m.server_id = NEW.active_server_tag_id
        AND s.server_tag IS NOT NULL
    )
  THEN
    RAISE EXCEPTION 'You can only equip a tag from a server you belong to.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_guard_active_server_tag ON public.profiles;
CREATE TRIGGER skool_guard_active_server_tag
  BEFORE INSERT OR UPDATE OF active_server_tag_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.skool_guard_active_server_tag();

CREATE OR REPLACE FUNCTION public.skool_clear_departed_server_tag()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles
  SET active_server_tag_id = NULL
  WHERE id = OLD.user_id
    AND active_server_tag_id = OLD.server_id;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS skool_clear_departed_server_tag ON public.server_members;
CREATE TRIGGER skool_clear_departed_server_tag
  AFTER DELETE ON public.server_members
  FOR EACH ROW EXECUTE FUNCTION public.skool_clear_departed_server_tag();

CREATE OR REPLACE FUNCTION public.skool_update_server_tag(p_server_id UUID, p_tag TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  clean_tag TEXT := NULLIF(upper(btrim(COALESCE(p_tag, ''))), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.servers s
    WHERE s.id = p_server_id
      AND (
        s.owner_id = auth.uid()
        OR (
          s.is_system
          AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner)
        )
      )
  ) THEN
    RAISE EXCEPTION 'Only the server owner can edit its tag.';
  END IF;
  IF clean_tag IS NOT NULL AND clean_tag !~ '^[A-Z0-9]{2,4}$' THEN
    RAISE EXCEPTION 'Server tags must contain 2 to 4 letters or numbers.';
  END IF;
  UPDATE public.servers SET server_tag = clean_tag WHERE id = p_server_id;
  IF clean_tag IS NULL THEN
    UPDATE public.profiles SET active_server_tag_id = NULL WHERE active_server_tag_id = p_server_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_my_server_tags()
RETURNS TABLE(
  server_id UUID,
  server_name TEXT,
  tag TEXT,
  icon_color TEXT,
  active BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    s.id,
    s.name,
    s.server_tag,
    s.icon_color,
    p.active_server_tag_id = s.id
  FROM public.server_members m
  JOIN public.servers s ON s.id = m.server_id
  JOIN public.profiles p ON p.id = m.user_id
  WHERE m.user_id = auth.uid()
    AND s.server_tag IS NOT NULL
  ORDER BY (p.active_server_tag_id = s.id) DESC, s.name;
$$;

CREATE OR REPLACE FUNCTION public.skool_set_active_server_tag(p_server_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF p_server_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.server_members m
      JOIN public.servers s ON s.id = m.server_id
      WHERE m.user_id = auth.uid()
        AND m.server_id = p_server_id
        AND s.server_tag IS NOT NULL
    )
  THEN
    RAISE EXCEPTION 'You can only equip a tag from a server you belong to.';
  END IF;
  UPDATE public.profiles SET active_server_tag_id = p_server_id WHERE id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_visible_server_tags()
RETURNS TABLE(
  user_id UUID,
  server_id UUID,
  server_name TEXT,
  tag TEXT,
  icon_color TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.id, s.id, s.name, s.server_tag, s.icon_color
  FROM public.profiles p
  JOIN public.servers s ON s.id = p.active_server_tag_id
  WHERE s.server_tag IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.skool_update_server_tag(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_my_server_tags() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_set_active_server_tag(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_visible_server_tags() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_update_server_tag(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_my_server_tags() TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_set_active_server_tag(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_visible_server_tags() TO authenticated;

COMMIT;
