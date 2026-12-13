-- Private suggestion submission with owner review and public resolved decisions.
BEGIN;

CREATE TABLE IF NOT EXISTS public.suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submitter_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitter_username TEXT NOT NULL,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 5 AND 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  added_at TIMESTAMPTZ,
  added_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.suggestions
  ADD COLUMN IF NOT EXISTS added_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS added_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS suggestions_status_created_idx
  ON public.suggestions(status, created_at DESC);

ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS suggestions_read ON public.suggestions;
CREATE POLICY suggestions_read
  ON public.suggestions
  FOR SELECT
  TO authenticated
  USING (
    status <> 'pending'
    OR submitter_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = auth.uid() AND is_owner = TRUE
    )
  );

REVOKE ALL ON public.suggestions FROM anon, authenticated;
GRANT SELECT ON public.suggestions TO authenticated;

CREATE OR REPLACE FUNCTION public.skool_submit_suggestion(p_content TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_username TEXT;
  v_content TEXT := btrim(p_content);
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bans WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'You cannot submit suggestions.';
  END IF;
  IF char_length(v_content) < 5 OR char_length(v_content) > 2000 THEN
    RAISE EXCEPTION 'Suggestions must be between 5 and 2000 characters.';
  END IF;

  SELECT username INTO v_username
  FROM public.profiles
  WHERE id = auth.uid();
  IF v_username IS NULL THEN
    RAISE EXCEPTION 'Profile not found.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.suggestions
    WHERE submitter_id = auth.uid()
      AND status = 'pending'
      AND lower(content) = lower(v_content)
  ) THEN
    RAISE EXCEPTION 'You already submitted this suggestion.';
  END IF;

  INSERT INTO public.suggestions (submitter_id, submitter_username, content)
  VALUES (auth.uid(), v_username, v_content)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_review_suggestion(
  p_suggestion_id UUID,
  p_approve BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND is_owner = TRUE
  ) THEN
    RAISE EXCEPTION 'Only owners can review suggestions.';
  END IF;

  UPDATE public.suggestions
  SET
    status = CASE WHEN p_approve THEN 'approved' ELSE 'declined' END,
    reviewed_at = NOW(),
    reviewed_by = auth.uid()
  WHERE id = p_suggestion_id
    AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This suggestion is no longer pending.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_mark_suggestion_added(p_suggestion_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND is_owner = TRUE
  ) THEN
    RAISE EXCEPTION 'Only owners can mark suggestions as added.';
  END IF;

  UPDATE public.suggestions
  SET
    added_at = NOW(),
    added_by = auth.uid()
  WHERE id = p_suggestion_id
    AND status = 'approved'
    AND added_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This suggestion is not accepted or was already marked as added.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_submit_suggestion(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_review_suggestion(UUID, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_mark_suggestion_added(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_submit_suggestion(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_review_suggestion(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.skool_mark_suggestion_added(UUID) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'suggestions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.suggestions;
  END IF;
END
$$;

COMMIT;
