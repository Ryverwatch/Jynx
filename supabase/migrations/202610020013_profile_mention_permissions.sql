-- Make mention permissions follow the account ID, even after username changes.
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_be_pinged BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE public.profiles
SET can_be_pinged = FALSE
WHERE lower(username) = 'ryverwatch_';

UPDATE public.profiles
SET can_be_pinged = TRUE
WHERE id = 'b1099c71-1c09-4198-bd7f-fe7a301c225a';

CREATE OR REPLACE FUNCTION public.skool_protect_mention_permission()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.can_be_pinged IS DISTINCT FROM OLD.can_be_pinged
    AND auth.role() = 'authenticated'
  THEN
    RAISE EXCEPTION 'Mention permissions cannot be changed by users.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skool_protect_mention_permission
  ON public.profiles;

CREATE TRIGGER skool_protect_mention_permission
  BEFORE UPDATE OF can_be_pinged
  ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_protect_mention_permission();

COMMIT;
