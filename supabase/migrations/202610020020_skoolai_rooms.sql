-- Shared SKOOLAI rooms with room-scoped memory and 30-day inactivity cleanup.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_rooms (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  created_by UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_room_messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id UUID REFERENCES public.ai_rooms(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  username TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 8000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_rooms_activity_idx
  ON public.ai_rooms(last_activity_at DESC);
CREATE INDEX IF NOT EXISTS ai_room_messages_room_created_idx
  ON public.ai_room_messages(room_id, created_at);

ALTER TABLE public.ai_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_room_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_rooms_read" ON public.ai_rooms;
CREATE POLICY "ai_rooms_read" ON public.ai_rooms
  FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "ai_rooms_insert" ON public.ai_rooms;
CREATE POLICY "ai_rooms_insert" ON public.ai_rooms
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = created_by
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "ai_rooms_delete" ON public.ai_rooms;
CREATE POLICY "ai_rooms_delete" ON public.ai_rooms
  FOR DELETE TO authenticated
  USING (
    auth.uid() = created_by
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (is_admin = TRUE OR is_owner = TRUE)
    )
  );

DROP POLICY IF EXISTS "ai_room_messages_read" ON public.ai_room_messages;
CREATE POLICY "ai_room_messages_read" ON public.ai_room_messages
  FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "ai_room_messages_insert" ON public.ai_room_messages;
CREATE POLICY "ai_room_messages_insert" ON public.ai_room_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
    AND NOT EXISTS (
      SELECT 1 FROM public.timeouts
      WHERE user_id = auth.uid() AND expires_at > NOW()
    )
  );

CREATE OR REPLACE FUNCTION public.skool_touch_ai_room()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.ai_rooms
  SET last_activity_at = NEW.created_at
  WHERE id = NEW.room_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skool_touch_ai_room ON public.ai_room_messages;
CREATE TRIGGER skool_touch_ai_room
  AFTER INSERT ON public.ai_room_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_touch_ai_room();

CREATE OR REPLACE FUNCTION public.skool_cleanup_inactive_ai_rooms()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  DELETE FROM public.ai_rooms
  WHERE last_activity_at < NOW() - INTERVAL '1 month';

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_touch_ai_room() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_cleanup_inactive_ai_rooms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_cleanup_inactive_ai_rooms() TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ai_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ai_room_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_room_messages;
  END IF;
END
$$;

COMMIT;
