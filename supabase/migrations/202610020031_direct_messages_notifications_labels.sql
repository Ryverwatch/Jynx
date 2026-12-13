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
