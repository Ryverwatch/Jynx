-- Shared short-form video feed for authenticated SKOOLchat users.
BEGIN;

CREATE TABLE IF NOT EXISTS public.skool_reals (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  username TEXT NOT NULL,
  video_url TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 220),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.skool_real_likes (
  real_id UUID REFERENCES public.skool_reals(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (real_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.skool_real_comments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  real_id UUID REFERENCES public.skool_reals(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  username TEXT NOT NULL,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.skool_real_views (
  real_id UUID REFERENCES public.skool_reals(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (real_id, user_id)
);

CREATE INDEX IF NOT EXISTS skool_reals_created_at_idx
  ON public.skool_reals(created_at DESC);
CREATE INDEX IF NOT EXISTS skool_real_comments_real_created_idx
  ON public.skool_real_comments(real_id, created_at);

ALTER TABLE public.skool_reals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skool_real_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skool_real_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skool_real_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "skool_reals_read" ON public.skool_reals;
CREATE POLICY "skool_reals_read" ON public.skool_reals
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "skool_reals_insert" ON public.skool_reals;
CREATE POLICY "skool_reals_insert" ON public.skool_reals
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
  );
DROP POLICY IF EXISTS "skool_reals_delete" ON public.skool_reals;
CREATE POLICY "skool_reals_delete" ON public.skool_reals
  FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (is_admin = TRUE OR is_owner = TRUE)
    )
  );

DROP POLICY IF EXISTS "skool_real_likes_read" ON public.skool_real_likes;
CREATE POLICY "skool_real_likes_read" ON public.skool_real_likes
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "skool_real_likes_insert" ON public.skool_real_likes;
CREATE POLICY "skool_real_likes_insert" ON public.skool_real_likes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "skool_real_likes_delete" ON public.skool_real_likes;
CREATE POLICY "skool_real_likes_delete" ON public.skool_real_likes
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "skool_real_comments_read" ON public.skool_real_comments;
CREATE POLICY "skool_real_comments_read" ON public.skool_real_comments
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "skool_real_comments_insert" ON public.skool_real_comments;
CREATE POLICY "skool_real_comments_insert" ON public.skool_real_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
  );
DROP POLICY IF EXISTS "skool_real_comments_delete" ON public.skool_real_comments;
CREATE POLICY "skool_real_comments_delete" ON public.skool_real_comments
  FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (is_admin = TRUE OR is_owner = TRUE)
    )
  );

-- View identities stay private. Authenticated clients can only use these
-- functions to record their own unique view and read aggregate counts.
CREATE OR REPLACE FUNCTION public.skool_record_real_view(p_real_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO public.skool_real_views (real_id, user_id)
  VALUES (p_real_id, auth.uid())
  ON CONFLICT DO NOTHING;

  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  RETURN inserted_count > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_real_view_counts()
RETURNS TABLE (real_id UUID, view_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT views.real_id, COUNT(*)::BIGINT
  FROM public.skool_real_views AS views
  WHERE auth.uid() IS NOT NULL
  GROUP BY views.real_id;
$$;

REVOKE ALL ON FUNCTION public.skool_record_real_view(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_real_view_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_record_real_view(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_real_view_counts() TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'skoolreals',
  'skoolreals',
  TRUE,
  104857600,
  ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "skool_reals_media_upload" ON storage.objects;
CREATE POLICY "skool_reals_media_upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'skoolreals'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
    AND NOT EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid())
  );
DROP POLICY IF EXISTS "skool_reals_media_delete" ON storage.objects;
CREATE POLICY "skool_reals_media_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'skoolreals'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DO $$
BEGIN

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'skool_reals'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.skool_reals;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'skool_real_likes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.skool_real_likes;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'skool_real_comments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.skool_real_comments;
  END IF;
END
$$;

COMMIT;
