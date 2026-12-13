-- Run this entire block in the Supabase SQL Editor to enable staff-managed
-- verification checkmarks and the /verify and /unverify commands.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'is_verified'
  ) THEN
    ALTER TABLE public.profiles
      ADD COLUMN is_verified BOOLEAN NOT NULL DEFAULT FALSE;

    -- Preserve the accounts verified by the previous app version only during
    -- the initial upgrade. Rerunning this block will not re-verify anyone.
    UPDATE public.profiles
    SET is_verified = TRUE
    WHERE lower(username) IN ('ycglife', 'ryverwatch_', 'cortis_bright', 'there');
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.skool_set_verified(
  p_username TEXT,
  p_is_verified BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
BEGIN
  IF NOT public.skool_is_moderator() THEN
    RAISE EXCEPTION 'Only admins and owners can change verification.';
  END IF;

  SELECT *
  INTO v_target
  FROM public.profiles
  WHERE lower(username) = lower(ltrim(btrim(p_username), '@'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF coalesce(v_target.is_verified, FALSE) = p_is_verified THEN
    IF p_is_verified THEN
      RAISE EXCEPTION 'This user is already verified.';
    ELSE
      RAISE EXCEPTION 'This user is not verified.';
    END IF;
  END IF;

  UPDATE public.profiles
  SET is_verified = p_is_verified
  WHERE id = v_target.id;

  RETURN v_target.username;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_guard_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() = 'authenticated'
    AND NEW.is_verified IS DISTINCT FROM OLD.is_verified
    AND NOT public.skool_is_moderator()
  THEN
    RAISE EXCEPTION 'Only admins and owners can change verification.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS skool_guard_verification ON public.profiles;
CREATE TRIGGER skool_guard_verification
  BEFORE UPDATE OF is_verified ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_guard_verification();

REVOKE ALL ON FUNCTION public.skool_set_verified(TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.skool_guard_verification() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_set_verified(TEXT, BOOLEAN) TO authenticated;

COMMIT;
