-- SKOOLchat manual database update
-- Paste this entire file into the Supabase SQL Editor and click Run.
-- This installs custom profile banners and Discord-style message reactions.

BEGIN;

-- ---------------------------------------------------------------------------
-- Custom profile banners
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS banner_url TEXT;

-- ---------------------------------------------------------------------------
-- Discord-style message reactions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.message_reactions (
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS message_reactions_message_created_idx
  ON public.message_reactions(message_id, created_at);

ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reactions_read" ON public.message_reactions;
CREATE POLICY "message_reactions_read"
  ON public.message_reactions
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "message_reactions_insert" ON public.message_reactions;
CREATE POLICY "message_reactions_insert"
  ON public.message_reactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.bans
      WHERE user_id = auth.uid()
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.timeouts
      WHERE user_id = auth.uid()
        AND expires_at > NOW()
    )
  );

DROP POLICY IF EXISTS "message_reactions_delete" ON public.message_reactions;
CREATE POLICY "message_reactions_delete"
  ON public.message_reactions
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Add reactions to Supabase Realtime without failing if already enabled.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'message_reactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime
      ADD TABLE public.message_reactions;
  END IF;
END
$$;

COMMIT;
