-- Legacy SKOOLchat owner/admin flags only apply inside the original system server.
BEGIN;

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
        SELECT 1
        FROM public.servers s
        JOIN public.profiles p ON p.id = auth.uid()
        WHERE s.id = p_server_id
          AND s.is_system
          AND (COALESCE(p.is_owner, FALSE) OR COALESCE(p.is_admin, FALSE))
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

-- Keep the legacy helper for older clients, but bind its answer to the system
-- server instead of combining roles from every server.
CREATE OR REPLACE FUNCTION public.skool_has_server_permission(p_permission TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT public.skool_has_server_permission_for(p_permission, s.id)
      FROM public.servers s
      WHERE s.is_system
      ORDER BY s.created_at
      LIMIT 1
    ),
    FALSE
  );
$$;

DROP POLICY IF EXISTS messages_role_manage_delete ON public.messages;
DROP POLICY IF EXISTS "messages_update" ON public.messages;
CREATE POLICY "messages_update" ON public.messages FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  );

DROP POLICY IF EXISTS "messages_delete" ON public.messages;
CREATE POLICY "messages_delete" ON public.messages FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  );

CREATE OR REPLACE FUNCTION public.skool_kick_server_member(p_server_id UUID, p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_roles', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage members.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = p_user_id) THEN
    RAISE EXCEPTION 'The server owner cannot be removed.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.servers s
    JOIN public.profiles p ON p.id = p_user_id
    WHERE s.id = p_server_id
      AND s.is_system
      AND p.is_owner
  ) THEN
    RAISE EXCEPTION 'The SKOOLchat owner cannot be removed from the main server.';
  END IF;
  DELETE FROM public.user_roles
  WHERE user_id = p_user_id
    AND role_id IN (SELECT id FROM public.roles WHERE server_id = p_server_id);
  DELETE FROM public.server_members WHERE server_id = p_server_id AND user_id = p_user_id;
END;
$$;

COMMIT;

-- ===========================================================================
-- 202610020030_reduce_storage_egress.sql
-- ===========================================================================
-- Reduce Storage egress and remove media that no longer belongs to live content.
BEGIN;

-- These limits are enforced by Supabase Storage even if a client bypasses the
-- app's smaller upload checks. Updating bucket configuration is supported;
-- deleting rows from storage.objects directly is not.
UPDATE storage.buckets
SET file_size_limit = 12582912
WHERE id = 'avatars';

UPDATE storage.buckets
SET file_size_limit = 20971520
WHERE id = 'skoolreals';

UPDATE storage.buckets
SET file_size_limit = 3145728
WHERE id = 'server-assets';

-- Storage objects must be deleted through the Storage API. These functions now
-- update relational records only; the client removes files before calling them.
CREATE OR REPLACE FUNCTION public.skool_update_server_icon(p_server_id UUID, p_icon_url TEXT, p_storage_path TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage this server.';
  END IF;
  UPDATE public.servers
  SET icon_url = p_icon_url, icon_storage_path = p_storage_path
  WHERE id = p_server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_delete_server(p_server_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND is_system) THEN
    RAISE EXCEPTION 'The main server cannot be deleted.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Only the server owner can delete this server.';
  END IF;
  DELETE FROM public.servers WHERE id = p_server_id;
END;
$$;

COMMIT;

-- ===========================================================================
-- 202610020031_direct_messages_notifications_labels.sql
-- ===========================================================================
BEGIN;

-- Usernames may contain ! in addition to the existing characters. Replace any
-- earlier username CHECK regardless of the constraint name used by setup.
DO $$
DECLARE constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT constraint_row.conname
    FROM pg_constraint constraint_row
    WHERE constraint_row.conrelid = 'public.profiles'::regclass
      AND constraint_row.contype = 'c'
      AND pg_get_constraintdef(constraint_row.oid) ILIKE '%username%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_check
  CHECK (username ~ '^[a-z0-9_!]{3,20}$');

CREATE OR REPLACE FUNCTION public.skool_update_username(p_username TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE clean_username TEXT := lower(btrim(p_username));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated.'; END IF;
  IF clean_username !~ '^[a-z0-9_!]{3,20}$' THEN
    RAISE EXCEPTION 'Usernames must use 3 to 20 lowercase letters, numbers, underscores, or exclamation points.';
  END IF;
  UPDATE public.profiles SET username = clean_username WHERE id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found.'; END IF;
  UPDATE public.messages SET username = clean_username WHERE user_id = auth.uid();
  IF to_regclass('public.skool_reals') IS NOT NULL THEN
    EXECUTE 'UPDATE public.skool_reals SET username = $1 WHERE user_id = $2' USING clean_username, auth.uid();
  END IF;
  IF to_regclass('public.skool_real_comments') IS NOT NULL THEN
    EXECUTE 'UPDATE public.skool_real_comments SET username = $1 WHERE user_id = $2' USING clean_username, auth.uid();
  END IF;
  IF to_regclass('public.reports') IS NOT NULL THEN
    EXECUTE 'UPDATE public.reports SET reporter_username = $1 WHERE reporter_id = $2' USING clean_username, auth.uid();
    EXECUTE 'UPDATE public.reports SET target_username = $1 WHERE target_id = $2' USING clean_username, auth.uid();
  END IF;
  IF to_regclass('public.suggestions') IS NOT NULL THEN
    EXECUTE 'UPDATE public.suggestions SET submitter_username = $1 WHERE submitter_id = $2' USING clean_username, auth.uid();
  END IF;
  RETURN clean_username;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Username already taken.';
END;
$$;

CREATE TABLE IF NOT EXISTS public.direct_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_one UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_two UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (user_one <> user_two),
  UNIQUE (user_one, user_two)
);

CREATE TABLE IF NOT EXISTS public.direct_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 4000),
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS direct_messages_conversation_created_idx
  ON public.direct_messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('mention', 'direct_message')),
  channel_id TEXT REFERENCES public.channels(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  direct_message_id UUID REFERENCES public.direct_messages(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_mention_once
  ON public.notifications(recipient_id, message_id) WHERE kind = 'mention';
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dm_once
  ON public.notifications(recipient_id, direct_message_id) WHERE kind = 'direct_message';
CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx
  ON public.notifications(recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_labels (
  labeler_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (label IN (
    'friend', 'best friend', 'close friend', 'boyfriend', 'girlfriend', 'partner',
    'crush', 'sibling', 'brother', 'sister', 'cousin', 'classmate', 'teammate',
    'study buddy', 'gaming buddy', 'roommate', 'neighbor', 'coworker', 'teacher',
    'student', 'mentor', 'mentee', 'acquaintance', 'mutual', 'favorite person',
    'trusted', 'family friend', 'ex', 'rival', 'other'
  )),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (labeler_id, target_id),
  CHECK (labeler_id <> target_id)
);

ALTER TABLE public.direct_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_labels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS direct_conversations_member_read ON public.direct_conversations;
CREATE POLICY direct_conversations_member_read ON public.direct_conversations
  FOR SELECT TO authenticated USING (auth.uid() IN (user_one, user_two));

DROP POLICY IF EXISTS direct_messages_member_read ON public.direct_messages;
CREATE POLICY direct_messages_member_read ON public.direct_messages
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id AND auth.uid() IN (conversation.user_one, conversation.user_two))
  );
DROP POLICY IF EXISTS direct_messages_member_insert ON public.direct_messages;
CREATE POLICY direct_messages_member_insert ON public.direct_messages
  FOR INSERT TO authenticated WITH CHECK (
    sender_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id AND auth.uid() IN (conversation.user_one, conversation.user_two)
    )
  );
DROP POLICY IF EXISTS direct_messages_recipient_update ON public.direct_messages;

DROP POLICY IF EXISTS notifications_owner_read ON public.notifications;
CREATE POLICY notifications_owner_read ON public.notifications
  FOR SELECT TO authenticated USING (recipient_id = auth.uid());
DROP POLICY IF EXISTS notifications_owner_update ON public.notifications;
CREATE POLICY notifications_owner_update ON public.notifications
  FOR UPDATE TO authenticated USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());
DROP POLICY IF EXISTS notifications_owner_delete ON public.notifications;
CREATE POLICY notifications_owner_delete ON public.notifications
  FOR DELETE TO authenticated USING (recipient_id = auth.uid());

DROP POLICY IF EXISTS user_labels_pair_read ON public.user_labels;
CREATE POLICY user_labels_pair_read ON public.user_labels
  FOR SELECT TO authenticated USING (auth.uid() IN (labeler_id, target_id));
DROP POLICY IF EXISTS user_labels_owner_insert ON public.user_labels;
CREATE POLICY user_labels_owner_insert ON public.user_labels
  FOR INSERT TO authenticated WITH CHECK (labeler_id = auth.uid());
DROP POLICY IF EXISTS user_labels_owner_update ON public.user_labels;
CREATE POLICY user_labels_owner_update ON public.user_labels
  FOR UPDATE TO authenticated USING (labeler_id = auth.uid()) WITH CHECK (labeler_id = auth.uid());
DROP POLICY IF EXISTS user_labels_owner_delete ON public.user_labels;
CREATE POLICY user_labels_owner_delete ON public.user_labels
  FOR DELETE TO authenticated USING (labeler_id = auth.uid());

CREATE OR REPLACE FUNCTION public.skool_get_or_create_dm(p_target_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE first_user UUID; second_user UUID; conversation_id UUID;
BEGIN
  IF auth.uid() IS NULL OR p_target_id = auth.uid() THEN RAISE EXCEPTION 'Invalid recipient.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_target_id) THEN RAISE EXCEPTION 'User not found.'; END IF;
  IF auth.uid()::TEXT < p_target_id::TEXT THEN first_user := auth.uid(); second_user := p_target_id;
  ELSE first_user := p_target_id; second_user := auth.uid(); END IF;
  INSERT INTO public.direct_conversations(user_one, user_two)
  VALUES (first_user, second_user)
  ON CONFLICT (user_one, user_two) DO UPDATE SET user_one = EXCLUDED.user_one
  RETURNING id INTO conversation_id;
  RETURN conversation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_mark_dm_read(p_conversation_id UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.direct_messages message
  SET read_at = COALESCE(message.read_at, NOW())
  WHERE message.conversation_id = p_conversation_id
    AND message.sender_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = p_conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    );
$$;

CREATE OR REPLACE FUNCTION public.skool_notify_direct_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE recipient UUID;
BEGIN
  SELECT CASE WHEN user_one = NEW.sender_id THEN user_two ELSE user_one END INTO recipient
  FROM public.direct_conversations WHERE id = NEW.conversation_id;
  INSERT INTO public.notifications(recipient_id, actor_id, kind, conversation_id, direct_message_id)
  VALUES (recipient, NEW.sender_id, 'direct_message', NEW.conversation_id, NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_notify_direct_message ON public.direct_messages;
CREATE TRIGGER skool_notify_direct_message AFTER INSERT ON public.direct_messages
  FOR EACH ROW EXECUTE FUNCTION public.skool_notify_direct_message();

CREATE OR REPLACE FUNCTION public.skool_notify_mentions()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE mentioned TEXT; recipient UUID;
BEGIN
  FOR mentioned IN SELECT DISTINCT lower((matches)[1])
    FROM regexp_matches(NEW.content, '@([a-z0-9_!]{3,20})', 'gi') AS matches
  LOOP
    SELECT profile.id INTO recipient
    FROM public.profiles profile
    JOIN public.channels channel ON channel.id = NEW.channel_id
    WHERE lower(profile.username) = mentioned
      AND public.skool_is_server_member(channel.server_id, profile.id);
    IF recipient IS NOT NULL AND recipient <> NEW.user_id THEN
      INSERT INTO public.notifications(recipient_id, actor_id, kind, channel_id, message_id)
      VALUES (recipient, NEW.user_id, 'mention', NEW.channel_id, NEW.id)
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS skool_notify_mentions ON public.messages;
CREATE TRIGGER skool_notify_mentions AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.skool_notify_mentions();

CREATE OR REPLACE FUNCTION public.skool_public_relationships(p_user_id UUID)
RETURNS TABLE(partner_id UUID, partner_username TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT reciprocal.labeler_id, profile.username
  FROM public.user_labels own
  JOIN public.user_labels reciprocal
    ON reciprocal.labeler_id = own.target_id AND reciprocal.target_id = own.labeler_id
  JOIN public.profiles profile ON profile.id = reciprocal.labeler_id
  WHERE own.labeler_id = p_user_id
    AND own.label IN ('boyfriend', 'girlfriend', 'partner')
    AND reciprocal.label IN ('boyfriend', 'girlfriend', 'partner');
$$;

REVOKE ALL ON FUNCTION public.skool_get_or_create_dm(UUID), public.skool_mark_dm_read(UUID),
  public.skool_notify_direct_message(), public.skool_notify_mentions(), public.skool_public_relationships(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_get_or_create_dm(UUID), public.skool_mark_dm_read(UUID),
  public.skool_public_relationships(UUID) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'direct_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_messages;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

COMMIT;

-- ===========================================================================
-- 202610020032_dm_media_and_themes.sql
-- ===========================================================================
BEGIN;

ALTER TABLE public.direct_messages
  ALTER COLUMN content DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT CHECK (media_type IN ('image'));

ALTER TABLE public.direct_messages DROP CONSTRAINT IF EXISTS direct_messages_content_check;
ALTER TABLE public.direct_messages DROP CONSTRAINT IF EXISTS direct_messages_content_or_media_check;
ALTER TABLE public.direct_messages
  ADD CONSTRAINT direct_messages_content_or_media_check
  CHECK (
    (content IS NOT NULL AND char_length(btrim(content)) BETWEEN 1 AND 4000)
    OR (media_url IS NOT NULL AND media_type = 'image')
  );

CREATE TABLE IF NOT EXISTS public.direct_conversation_preferences (
  conversation_id UUID NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme_mode TEXT NOT NULL DEFAULT 'default' CHECK (theme_mode IN ('default', 'dynamic', 'wallpaper')),
  accent_color TEXT NOT NULL DEFAULT '#B3241F' CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  wallpaper_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

ALTER TABLE public.direct_conversation_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS direct_preferences_owner_read ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_read ON public.direct_conversation_preferences
  FOR SELECT TO authenticated USING (
    user_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    )
  );
DROP POLICY IF EXISTS direct_preferences_owner_insert ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_insert ON public.direct_conversation_preferences
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    )
  );
DROP POLICY IF EXISTS direct_preferences_owner_update ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_update ON public.direct_conversation_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

COMMIT;

-- ===========================================================================
-- 202610020033_youtube_skoolreals.sql
-- ===========================================================================
BEGIN;

ALTER TABLE public.skool_reals
  ADD COLUMN IF NOT EXISTS video_source TEXT NOT NULL DEFAULT 'supabase'
    CHECK (video_source IN ('supabase', 'youtube')),
  ADD COLUMN IF NOT EXISTS youtube_video_id TEXT,
  ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'ready'
    CHECK (processing_status IN ('processing', 'ready', 'failed'));
ALTER TABLE public.skool_reals DROP CONSTRAINT IF EXISTS skool_reals_video_source_metadata_check;
ALTER TABLE public.skool_reals
  ADD CONSTRAINT skool_reals_video_source_metadata_check
  CHECK (
    (video_source = 'supabase' AND youtube_video_id IS NULL AND processing_status = 'ready')
    OR (video_source = 'youtube' AND youtube_video_id IS NOT NULL)
  );

DROP POLICY IF EXISTS "skool_reals_insert" ON public.skool_reals;
CREATE POLICY "skool_reals_insert" ON public.skool_reals
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND video_source = 'supabase'
    AND youtube_video_id IS NULL
    AND processing_status = 'ready'
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "skool_reals_delete" ON public.skool_reals;
CREATE POLICY "skool_reals_delete" ON public.skool_reals
  FOR DELETE TO authenticated
  USING (
    video_source = 'supabase'
    AND (
      auth.uid() = user_id
      OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND (is_admin = TRUE OR is_owner = TRUE)
      )
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS skool_reals_youtube_video_id_unique
  ON public.skool_reals(youtube_video_id)
  WHERE youtube_video_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.youtube_upload_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0 AND file_size <= 536870912),
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 220),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'complete', 'failed')),
  youtube_video_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS youtube_upload_jobs_user_created_idx
  ON public.youtube_upload_jobs(user_id, created_at DESC);

ALTER TABLE public.youtube_upload_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS youtube_upload_jobs_owner_read ON public.youtube_upload_jobs;
CREATE POLICY youtube_upload_jobs_owner_read ON public.youtube_upload_jobs
  FOR SELECT TO authenticated USING (user_id = auth.uid());

COMMIT;
-- ===========================================================================
-- 202610020034_member_custom_server_invites.sql
-- ===========================================================================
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

-- ===========================================================================
-- 202610020035_username_signin.sql
-- ===========================================================================
-- Resolve a username to its private Auth email for the server Edge Function.
-- This helper intentionally remains unavailable to browser roles.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_username_login_email(p_username TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth_user.email::TEXT
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.username = lower(ltrim(btrim(p_username), '@'))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.skool_username_login_email(TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.skool_username_login_email(TEXT) TO service_role;

COMMIT;

-- ===========================================================================
-- 202610020036_username_signin_without_edge_function.sql
-- ===========================================================================
-- Allow username/password sign-in without an Edge Function.
-- The Auth email is returned only when the supplied password is correct.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.skool_username_login_credentials(
  p_username TEXT,
  p_password TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_username TEXT := lower(ltrim(btrim(p_username), '@'));
  account_email TEXT;
  password_hash TEXT;
BEGIN
  IF clean_username !~ '^[a-z0-9_!]{3,20}$'
    OR p_password IS NULL
    OR char_length(p_password) < 1
    OR char_length(p_password) > 72
  THEN
    RETURN NULL;
  END IF;

  SELECT auth_user.email::TEXT, auth_user.encrypted_password
  INTO account_email, password_hash
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.username = clean_username
  LIMIT 1;

  IF account_email IS NULL
    OR password_hash IS NULL
    OR extensions.crypt(p_password, password_hash) <> password_hash
  THEN
    RETURN NULL;
  END IF;

  RETURN account_email;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) TO anon;

COMMIT;

-- ===========================================================================
-- 202610020037_stabilize_direct_messages.sql
-- ===========================================================================
-- Prevent read-receipt updates from repeatedly triggering themselves through
-- Realtime. Only unread messages need to be changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_mark_dm_read(p_conversation_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.direct_messages AS message
  SET read_at = NOW()
  WHERE message.conversation_id = p_conversation_id
    AND message.sender_id <> auth.uid()
    AND message.read_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.direct_conversations AS conversation
      WHERE conversation.id = p_conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    );
$$;

REVOKE ALL ON FUNCTION public.skool_mark_dm_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_mark_dm_read(UUID) TO authenticated;

COMMIT;

-- ===========================================================================
-- 202610020038_friends_group_dms_and_school_tools.sql
-- ===========================================================================
-- Friends and group direct messages.
-- Run this migration manually in the Supabase SQL Editor.
BEGIN;

CREATE TABLE IF NOT EXISTS public.friendships (
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_unique
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE TABLE IF NOT EXISTS public.group_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.group_conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.group_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.group_direct_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.group_conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS group_direct_messages_created_idx
  ON public.group_direct_messages(conversation_id, created_at DESC);

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_direct_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS friendships_pair_read ON public.friendships;
CREATE POLICY friendships_pair_read ON public.friendships FOR SELECT TO authenticated
  USING (auth.uid() IN (requester_id, addressee_id));
DROP POLICY IF EXISTS friendships_request ON public.friendships;
CREATE POLICY friendships_request ON public.friendships FOR INSERT TO authenticated
  WITH CHECK (requester_id = auth.uid() AND status = 'pending');
DROP POLICY IF EXISTS friendships_pair_delete ON public.friendships;
CREATE POLICY friendships_pair_delete ON public.friendships FOR DELETE TO authenticated
  USING (auth.uid() IN (requester_id, addressee_id));

CREATE OR REPLACE FUNCTION public.skool_accept_friend_request(p_requester_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.friendships
  SET status = 'accepted', updated_at = NOW()
  WHERE requester_id = p_requester_id
    AND addressee_id = auth.uid()
    AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Friend request not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_is_group_dm_member(p_conversation_id UUID, p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_conversation_members
    WHERE conversation_id = p_conversation_id AND user_id = p_user_id
  );
$$;

DROP POLICY IF EXISTS group_conversations_member_read ON public.group_conversations;
CREATE POLICY group_conversations_member_read ON public.group_conversations FOR SELECT TO authenticated
  USING (public.skool_is_group_dm_member(id));
DROP POLICY IF EXISTS group_members_member_read ON public.group_conversation_members;
CREATE POLICY group_members_member_read ON public.group_conversation_members FOR SELECT TO authenticated
  USING (public.skool_is_group_dm_member(conversation_id));
DROP POLICY IF EXISTS group_messages_member_read ON public.group_direct_messages;
CREATE POLICY group_messages_member_read ON public.group_direct_messages FOR SELECT TO authenticated
  USING (public.skool_is_group_dm_member(conversation_id));
DROP POLICY IF EXISTS group_messages_member_insert ON public.group_direct_messages;
CREATE POLICY group_messages_member_insert ON public.group_direct_messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND public.skool_is_group_dm_member(conversation_id));

CREATE OR REPLACE FUNCTION public.skool_create_group_dm(p_name TEXT, p_member_ids UUID[])
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE conversation_id UUID; member_id UUID; unique_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated.'; END IF;
  SELECT count(DISTINCT value) INTO unique_count FROM unnest(p_member_ids) AS value
    WHERE value <> auth.uid();
  IF unique_count < 2 OR unique_count > 9 THEN
    RAISE EXCEPTION 'Choose between 2 and 9 other people.';
  END IF;
  IF char_length(btrim(p_name)) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Enter a group name.'; END IF;
  INSERT INTO public.group_conversations(owner_id, name)
    VALUES (auth.uid(), btrim(p_name)) RETURNING id INTO conversation_id;
  INSERT INTO public.group_conversation_members(conversation_id, user_id)
    VALUES (conversation_id, auth.uid());
  FOR member_id IN SELECT DISTINCT value FROM unnest(p_member_ids) AS value WHERE value <> auth.uid()
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = member_id) THEN
      RAISE EXCEPTION 'A selected member no longer exists.';
    END IF;
    INSERT INTO public.group_conversation_members(conversation_id, user_id) VALUES (conversation_id, member_id);
  END LOOP;
  RETURN conversation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_accept_friend_request(UUID), public.skool_is_group_dm_member(UUID, UUID), public.skool_create_group_dm(TEXT, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_accept_friend_request(UUID), public.skool_is_group_dm_member(UUID, UUID), public.skool_create_group_dm(TEXT, UUID[]) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'friendships') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_direct_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_direct_messages;
  END IF;
END $$;

COMMIT;

-- ===========================================================================
-- 202610020039_repair_username_signin.sql
-- ===========================================================================
-- Recreate username/password sign-in for databases whose consolidated setup
-- previously stopped before migration 202610020036.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.skool_username_login_credentials(
  p_username TEXT,
  p_password TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_username TEXT := lower(ltrim(btrim(p_username), '@'));
  account_email TEXT;
  password_hash TEXT;
BEGIN
  IF clean_username !~ '^[a-z0-9_!]{3,20}$'
    OR p_password IS NULL
    OR char_length(p_password) < 1
    OR char_length(p_password) > 72
  THEN
    RETURN NULL;
  END IF;

  SELECT auth_user.email::TEXT, auth_user.encrypted_password
  INTO account_email, password_hash
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.username = clean_username
  LIMIT 1;

  IF account_email IS NULL
    OR password_hash IS NULL
    OR extensions.crypt(p_password, password_hash) <> password_hash
  THEN
    RETURN NULL;
  END IF;

  RETURN account_email;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.skool_username_login_credentials(TEXT, TEXT) TO anon;

-- Make the repaired RPC visible immediately instead of waiting for PostgREST's
-- schema cache to refresh on its own.
NOTIFY pgrst, 'reload schema';

COMMIT;
