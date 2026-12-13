-- Functional Discord-style server settings tabs.
BEGIN;

ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS banner_color TEXT NOT NULL DEFAULT '#B3241F'
  CHECK (banner_color ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS icon_url TEXT;
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS icon_storage_path TEXT;
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS traits TEXT[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(traits) <= 5);
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS games TEXT[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(games) <= 10);
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS welcome_message TEXT NOT NULL DEFAULT ''
  CHECK (char_length(welcome_message) <= 500);
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS verification_level TEXT NOT NULL DEFAULT 'none'
  CHECK (verification_level IN ('none', 'low', 'medium', 'high'));
ALTER TABLE public.servers ADD COLUMN IF NOT EXISTS default_notifications TEXT NOT NULL DEFAULT 'all'
  CHECK (default_notifications IN ('all', 'mentions'));

CREATE TABLE IF NOT EXISTS public.server_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('emoji', 'sticker', 'sound')),
  name TEXT NOT NULL CHECK (name ~ '^[A-Za-z0-9_-]{1,32}$'),
  url TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  created_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (server_id, kind, name)
);

CREATE TABLE IF NOT EXISTS public.server_bans (
  server_id UUID NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  banned_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT 'No reason provided.' CHECK (char_length(reason) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (server_id, user_id)
);

ALTER TABLE public.server_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_bans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS server_assets_read ON public.server_assets;
CREATE POLICY server_assets_read ON public.server_assets FOR SELECT TO authenticated
  USING (public.skool_is_server_member(server_id));
DROP POLICY IF EXISTS server_assets_manage ON public.server_assets;
CREATE POLICY server_assets_manage ON public.server_assets FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('manage_server', server_id))
  WITH CHECK (public.skool_has_server_permission_for('manage_server', server_id));

DROP POLICY IF EXISTS server_bans_manage ON public.server_bans;
CREATE POLICY server_bans_manage ON public.server_bans FOR ALL TO authenticated
  USING (public.skool_has_server_permission_for('manage_server', server_id))
  WITH CHECK (public.skool_has_server_permission_for('manage_server', server_id));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'server-assets',
  'server-assets',
  TRUE,
  10485760,
  ARRAY['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS server_assets_storage_insert ON storage.objects;
CREATE POLICY server_assets_storage_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'server-assets'
    AND public.skool_has_server_permission_for('manage_server', ((storage.foldername(name))[1])::UUID)
  );
DROP POLICY IF EXISTS server_assets_storage_update ON storage.objects;
CREATE POLICY server_assets_storage_update ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'server-assets'
    AND public.skool_has_server_permission_for('manage_server', ((storage.foldername(name))[1])::UUID)
  )
  WITH CHECK (
    bucket_id = 'server-assets'
    AND public.skool_has_server_permission_for('manage_server', ((storage.foldername(name))[1])::UUID)
  );
DROP POLICY IF EXISTS server_assets_storage_delete ON storage.objects;
CREATE POLICY server_assets_storage_delete ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'server-assets'
    AND public.skool_has_server_permission_for('manage_server', ((storage.foldername(name))[1])::UUID)
  );

CREATE OR REPLACE FUNCTION public.skool_update_server_profile(
  p_server_id UUID,
  p_name TEXT,
  p_description TEXT,
  p_banner_color TEXT,
  p_traits TEXT[],
  p_games TEXT[],
  p_welcome_message TEXT,
  p_verification_level TEXT,
  p_default_notifications TEXT,
  p_discoverable BOOLEAN,
  p_discovery_tags TEXT[]
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage this server.';
  END IF;
  IF char_length(btrim(p_name)) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Server names must be 1 to 60 characters.'; END IF;
  IF char_length(COALESCE(p_description, '')) > 300 THEN RAISE EXCEPTION 'Description is too long.'; END IF;
  IF p_banner_color !~ '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'Invalid banner color.'; END IF;
  IF cardinality(COALESCE(p_traits, '{}')) > 5 OR cardinality(COALESCE(p_games, '{}')) > 10 THEN RAISE EXCEPTION 'Too many traits or games.'; END IF;
  IF p_verification_level NOT IN ('none', 'low', 'medium', 'high') THEN RAISE EXCEPTION 'Invalid verification level.'; END IF;
  IF p_default_notifications NOT IN ('all', 'mentions') THEN RAISE EXCEPTION 'Invalid notification setting.'; END IF;
  UPDATE public.servers SET
    name = btrim(p_name),
    description = btrim(COALESCE(p_description, '')),
    banner_color = p_banner_color,
    traits = COALESCE(p_traits, '{}'),
    games = COALESCE(p_games, '{}'),
    welcome_message = btrim(COALESCE(p_welcome_message, '')),
    verification_level = p_verification_level,
    default_notifications = p_default_notifications,
    discoverable = COALESCE(p_discoverable, FALSE),
    discovery_tags = COALESCE(p_discovery_tags, '{}')
  WHERE id = p_server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_update_server_icon(p_server_id UUID, p_icon_url TEXT, p_storage_path TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE old_path TEXT;
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN RAISE EXCEPTION 'You cannot manage this server.'; END IF;
  SELECT icon_storage_path INTO old_path FROM public.servers WHERE id = p_server_id;
  UPDATE public.servers SET icon_url = p_icon_url, icon_storage_path = p_storage_path WHERE id = p_server_id;
  IF old_path IS NOT NULL AND old_path <> p_storage_path THEN
    DELETE FROM storage.objects WHERE bucket_id = 'server-assets' AND name = old_path;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_meets_channel_verification(p_channel_id TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.channels c
    JOIN public.servers s ON s.id = c.server_id
    JOIN public.server_members m ON m.server_id = s.id AND m.user_id = auth.uid()
    JOIN auth.users u ON u.id = auth.uid()
    WHERE c.id = p_channel_id
      AND (
        public.skool_has_server_permission_for('manage_channels', s.id)
        OR s.verification_level = 'none'
        OR (s.verification_level = 'low' AND u.email_confirmed_at IS NOT NULL)
        OR (s.verification_level = 'medium' AND u.created_at <= NOW() - INTERVAL '5 minutes')
        OR (s.verification_level = 'high' AND m.joined_at <= NOW() - INTERVAL '10 minutes')
      )
  );
$$;

DROP POLICY IF EXISTS skool_server_verification_send ON public.messages;
CREATE POLICY skool_server_verification_send ON public.messages
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.skool_meets_channel_verification(channel_id));

CREATE OR REPLACE FUNCTION public.skool_server_member_directory(p_server_id UUID)
RETURNS TABLE(user_id UUID, username TEXT, display_name TEXT, joined_at TIMESTAMPTZ, role_ids UUID[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.id, p.username, COALESCE(p.display_name, p.username), m.joined_at,
    COALESCE(array_agg(r.id) FILTER (WHERE r.id IS NOT NULL), '{}')
  FROM public.server_members m
  JOIN public.profiles p ON p.id = m.user_id
  LEFT JOIN public.user_roles ur ON ur.user_id = m.user_id
  LEFT JOIN public.roles r ON r.id = ur.role_id AND r.server_id = m.server_id
  WHERE m.server_id = p_server_id
    AND public.skool_has_server_permission_for('manage_roles', p_server_id)
  GROUP BY p.id, p.username, p.display_name, m.joined_at
  ORDER BY m.joined_at;
$$;

CREATE OR REPLACE FUNCTION public.skool_kick_server_member(p_server_id UUID, p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_roles', p_server_id) THEN RAISE EXCEPTION 'You cannot manage members.'; END IF;
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = p_user_id) THEN RAISE EXCEPTION 'The server owner cannot be removed.'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_owner) THEN RAISE EXCEPTION 'The SKOOLchat owner cannot be removed.'; END IF;
  DELETE FROM public.user_roles
  WHERE user_id = p_user_id
    AND role_id IN (SELECT id FROM public.roles WHERE server_id = p_server_id);
  DELETE FROM public.server_members WHERE server_id = p_server_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_guard_banned_server_membership()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.server_bans WHERE server_id = NEW.server_id AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'You are banned from this server.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_guard_banned_server_membership ON public.server_members;
CREATE TRIGGER skool_guard_banned_server_membership
  BEFORE INSERT ON public.server_members
  FOR EACH ROW EXECUTE FUNCTION public.skool_guard_banned_server_membership();

CREATE OR REPLACE FUNCTION public.skool_ban_server_member(p_server_id UUID, p_username TEXT, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE target_id UUID;
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN RAISE EXCEPTION 'You cannot ban members.'; END IF;
  SELECT id INTO target_id FROM public.profiles WHERE username = lower(btrim(p_username));
  IF target_id IS NULL THEN RAISE EXCEPTION 'Username not found.'; END IF;
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = target_id) THEN RAISE EXCEPTION 'The server owner cannot be banned.'; END IF;
  INSERT INTO public.server_bans (server_id, user_id, banned_by, reason)
  VALUES (p_server_id, target_id, auth.uid(), COALESCE(NULLIF(btrim(p_reason), ''), 'No reason provided.'))
  ON CONFLICT (server_id, user_id) DO UPDATE SET reason = EXCLUDED.reason, banned_by = auth.uid(), created_at = NOW();
  DELETE FROM public.user_roles
  WHERE user_id = target_id
    AND role_id IN (SELECT id FROM public.roles WHERE server_id = p_server_id);
  DELETE FROM public.server_members WHERE server_id = p_server_id AND user_id = target_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_unban_server_member(p_server_id UUID, p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN RAISE EXCEPTION 'You cannot unban members.'; END IF;
  DELETE FROM public.server_bans WHERE server_id = p_server_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_server_ban_directory(p_server_id UUID)
RETURNS TABLE(user_id UUID, username TEXT, reason TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT b.user_id, p.username, b.reason, b.created_at
  FROM public.server_bans b JOIN public.profiles p ON p.id = b.user_id
  WHERE b.server_id = p_server_id
    AND public.skool_has_server_permission_for('manage_server', p_server_id)
  ORDER BY b.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.skool_delete_server(p_server_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND is_system) THEN RAISE EXCEPTION 'The main server cannot be deleted.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = auth.uid()) THEN RAISE EXCEPTION 'Only the server owner can delete this server.'; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'server-assets' AND name LIKE p_server_id::TEXT || '/%';
  DELETE FROM public.servers WHERE id = p_server_id;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_update_server_profile(UUID, TEXT, TEXT, TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT, BOOLEAN, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_update_server_icon(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_meets_channel_verification(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_server_member_directory(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_kick_server_member(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_ban_server_member(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_unban_server_member(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_server_ban_directory(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_delete_server(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_update_server_profile(UUID, TEXT, TEXT, TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT, BOOLEAN, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_update_server_icon(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_meets_channel_verification(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_server_member_directory(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_kick_server_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_ban_server_member(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_unban_server_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_server_ban_directory(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_delete_server(UUID) TO authenticated;

COMMIT;
