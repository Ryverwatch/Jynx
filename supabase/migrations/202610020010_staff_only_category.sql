-- Restrict the "Admins and Owners" category and its channels to staff.
BEGIN;

ALTER TABLE public.channels
  ADD COLUMN IF NOT EXISTS staff_only BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.channels
SET staff_only = TRUE
WHERE type = 'category'
  AND btrim(
    regexp_replace(
      lower(replace(name, '&', 'and')),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  ) IN ('admins and owners', 'admin and owners');

CREATE OR REPLACE FUNCTION public.skool_mark_staff_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  normalized_name TEXT;
BEGIN
  normalized_name := btrim(
    regexp_replace(
      lower(replace(NEW.name, '&', 'and')),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  );

  IF NEW.type = 'category'
    AND normalized_name IN ('admins and owners', 'admin and owners')
  THEN
    NEW.staff_only := TRUE;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skool_mark_staff_category
  ON public.channels;

CREATE TRIGGER skool_mark_staff_category
  BEFORE INSERT OR UPDATE OF name, type
  ON public.channels
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_mark_staff_category();

CREATE OR REPLACE FUNCTION public.skool_can_access_channel(
  p_channel_id TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.channels AS channel
      LEFT JOIN public.channels AS category
        ON category.id = channel.category_id
      WHERE channel.id = p_channel_id
        AND (
          EXISTS (
            SELECT 1
            FROM public.profiles
            WHERE id = auth.uid()
              AND (
                COALESCE(is_admin, FALSE)
                OR COALESCE(is_owner, FALSE)
              )
          )
          OR (
            NOT COALESCE(channel.staff_only, FALSE)
            AND NOT COALESCE(category.staff_only, FALSE)
          )
        )
    );
$$;

REVOKE ALL
  ON FUNCTION public.skool_can_access_channel(TEXT)
  FROM PUBLIC;

GRANT EXECUTE
  ON FUNCTION public.skool_can_access_channel(TEXT)
  TO authenticated;

DROP POLICY IF EXISTS channels_read
  ON public.channels;

CREATE POLICY channels_read
  ON public.channels
  FOR SELECT
  TO authenticated
  USING (public.skool_can_access_channel(id));

DROP POLICY IF EXISTS skool_staff_channel_access
  ON public.messages;

CREATE POLICY skool_staff_channel_access
  ON public.messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.skool_can_access_channel(channel_id))
  WITH CHECK (public.skool_can_access_channel(channel_id));

COMMIT;
