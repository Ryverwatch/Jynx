-- Run this entire block in the Supabase SQL Editor to add likes and replies
-- to SKOOLreals comments.
BEGIN;

ALTER TABLE public.skool_real_comments
  ADD COLUMN IF NOT EXISTS parent_comment_id UUID
  REFERENCES public.skool_real_comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS skool_real_comments_parent_idx
  ON public.skool_real_comments(parent_comment_id, created_at);

CREATE TABLE IF NOT EXISTS public.skool_real_comment_likes (
  comment_id UUID REFERENCES public.skool_real_comments(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (comment_id, user_id)
);

ALTER TABLE public.skool_real_comment_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "skool_real_comment_likes_read" ON public.skool_real_comment_likes;
CREATE POLICY "skool_real_comment_likes_read"
  ON public.skool_real_comment_likes
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "skool_real_comment_likes_insert" ON public.skool_real_comment_likes;
CREATE POLICY "skool_real_comment_likes_insert"
  ON public.skool_real_comment_likes
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.bans WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "skool_real_comment_likes_delete" ON public.skool_real_comment_likes;
CREATE POLICY "skool_real_comment_likes_delete"
  ON public.skool_real_comment_likes
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.skool_validate_real_comment_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent_real_id UUID;
  v_parent_parent_id UUID;
BEGIN
  IF NEW.parent_comment_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT real_id, parent_comment_id
  INTO v_parent_real_id, v_parent_parent_id
  FROM public.skool_real_comments
  WHERE id = NEW.parent_comment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The comment you are replying to no longer exists.';
  END IF;
  IF v_parent_real_id <> NEW.real_id THEN
    RAISE EXCEPTION 'Replies must belong to the same SKOOLreal.';
  END IF;
  IF v_parent_parent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Replies can only be one level deep.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skool_validate_real_comment_reply
  ON public.skool_real_comments;
CREATE TRIGGER skool_validate_real_comment_reply
  BEFORE INSERT OR UPDATE OF parent_comment_id, real_id
  ON public.skool_real_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_validate_real_comment_reply();

REVOKE ALL ON FUNCTION public.skool_validate_real_comment_reply() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'skool_real_comment_likes'
  ) THEN
    ALTER PUBLICATION supabase_realtime
      ADD TABLE public.skool_real_comment_likes;
  END IF;
END
$$;

COMMIT;
