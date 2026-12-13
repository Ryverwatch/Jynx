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
