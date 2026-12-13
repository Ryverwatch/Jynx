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
