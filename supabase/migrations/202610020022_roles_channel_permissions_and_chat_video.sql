-- Discord-style roles, channel overrides, and chat video uploads.
BEGIN;

CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  color TEXT NOT NULL DEFAULT '#B3241F' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  position INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  manage_channels BOOLEAN NOT NULL DEFAULT FALSE,
  manage_messages BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'roles'
      AND column_name = 'server_id'
  ) THEN
    DROP INDEX IF EXISTS public.roles_one_default_idx;
    INSERT INTO public.roles (id, name, color, position, is_default, server_id)
    VALUES (
      '00000000-0000-0000-0000-000000000001',
      'everyone',
      '#7A7876',
      -1000,
      TRUE,
      '00000000-0000-0000-0000-000000000100'
    )
    ON CONFLICT (id) DO UPDATE
      SET is_default = TRUE,
          server_id = COALESCE(public.roles.server_id, EXCLUDED.server_id);
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS roles_one_default_idx
      ON public.roles (is_default)
      WHERE is_default = TRUE;
    INSERT INTO public.roles (id, name, color, position, is_default)
    VALUES ('00000000-0000-0000-0000-000000000001', 'everyone', '#7A7876', -1000, TRUE)
    ON CONFLICT (id) DO UPDATE SET is_default = TRUE;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS public.channel_permission_overrides (
  channel_id TEXT NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  can_view BOOLEAN,
  can_send BOOLEAN,
  PRIMARY KEY (channel_id, role_id),
  CHECK (can_view IS NOT NULL OR can_send IS NOT NULL)
);

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_permission_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS roles_read ON public.roles;
CREATE POLICY roles_read ON public.roles FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS roles_owner_write ON public.roles;
CREATE POLICY roles_owner_write ON public.roles FOR ALL TO authenticated
  USING (NOT is_default AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_owner = TRUE))
  WITH CHECK (NOT is_default AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_owner = TRUE));

DROP POLICY IF EXISTS user_roles_read ON public.user_roles;
CREATE POLICY user_roles_read ON public.user_roles FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS user_roles_owner_write ON public.user_roles;
CREATE POLICY user_roles_owner_write ON public.user_roles FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_owner = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_owner = TRUE));

CREATE OR REPLACE FUNCTION public.skool_has_server_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (COALESCE(is_owner, FALSE) OR COALESCE(is_admin, FALSE))
    )
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = auth.uid()
        AND CASE p_permission
          WHEN 'manage_channels' THEN r.manage_channels
          WHEN 'manage_messages' THEN r.manage_messages
          ELSE FALSE
        END
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.skool_channel_permission(p_channel_id TEXT, p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  channel_row public.channels%ROWTYPE;
  category_row public.channels%ROWTYPE;
  allow_value BOOLEAN;
  deny_value BOOLEAN;
  override_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR p_permission NOT IN ('view', 'send') THEN
    RETURN FALSE;
  END IF;

  IF public.skool_has_server_permission('manage_channels') THEN
    RETURN TRUE;
  END IF;

  SELECT * INTO channel_row FROM public.channels WHERE id = p_channel_id;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  IF channel_row.category_id IS NOT NULL THEN
    SELECT * INTO category_row FROM public.channels WHERE id = channel_row.category_id;
  END IF;

  IF COALESCE(channel_row.staff_only, FALSE) OR COALESCE(category_row.staff_only, FALSE) THEN
    RETURN FALSE;
  END IF;

  IF p_permission = 'send' AND NOT public.skool_channel_permission(p_channel_id, 'view') THEN
    RETURN FALSE;
  END IF;

  SELECT
    COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = TRUE), FALSE),
    COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = FALSE), FALSE),
    count(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END)
  INTO allow_value, deny_value, override_count
  FROM public.channel_permission_overrides o
  JOIN public.roles r ON r.id = o.role_id
  WHERE o.channel_id = p_channel_id
    AND (r.is_default OR EXISTS (
      SELECT 1 FROM public.user_roles ur WHERE ur.role_id = r.id AND ur.user_id = auth.uid()
    ));

  IF override_count > 0 THEN RETURN allow_value; END IF;

  IF channel_row.category_id IS NOT NULL THEN
    SELECT
      COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = TRUE), FALSE),
      COALESCE(bool_or(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END = FALSE), FALSE),
      count(CASE p_permission WHEN 'view' THEN o.can_view WHEN 'send' THEN o.can_send END)
    INTO allow_value, deny_value, override_count
    FROM public.channel_permission_overrides o
    JOIN public.roles r ON r.id = o.role_id
    WHERE o.channel_id = channel_row.category_id
      AND (r.is_default OR EXISTS (
        SELECT 1 FROM public.user_roles ur WHERE ur.role_id = r.id AND ur.user_id = auth.uid()
      ));
    IF override_count > 0 THEN RETURN allow_value; END IF;
  END IF;

  IF p_permission = 'send' AND COALESCE(channel_row.read_only, FALSE) THEN RETURN FALSE; END IF;
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_has_server_permission(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_channel_permission(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_has_server_permission(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_channel_permission(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.skool_can_access_channel(p_channel_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.skool_channel_permission(p_channel_id, 'view');
$$;

DROP POLICY IF EXISTS channel_overrides_read ON public.channel_permission_overrides;
CREATE POLICY channel_overrides_read ON public.channel_permission_overrides
  FOR SELECT TO authenticated USING (public.skool_has_server_permission('manage_channels'));
DROP POLICY IF EXISTS channel_overrides_manage ON public.channel_permission_overrides;
CREATE POLICY channel_overrides_manage ON public.channel_permission_overrides
  FOR ALL TO authenticated
  USING (public.skool_has_server_permission('manage_channels'))
  WITH CHECK (public.skool_has_server_permission('manage_channels'));

DROP POLICY IF EXISTS channels_role_manage ON public.channels;
CREATE POLICY channels_role_manage ON public.channels FOR ALL TO authenticated
  USING (public.skool_has_server_permission('manage_channels'))
  WITH CHECK (public.skool_has_server_permission('manage_channels'));

DROP POLICY IF EXISTS skool_channel_send_access ON public.messages;
CREATE POLICY skool_channel_send_access ON public.messages
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.skool_channel_permission(channel_id, 'send'));

DROP POLICY IF EXISTS messages_role_manage_delete ON public.messages;
CREATE POLICY messages_role_manage_delete ON public.messages FOR DELETE TO authenticated
  USING (public.skool_has_server_permission('manage_messages'));

UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY[
      'image/png', 'image/jpeg', 'image/gif', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
WHERE id = 'avatars';

COMMIT;
