-- Keep Administrator opt-in for custom roles and prevent @everyone from becoming Administrator.
BEGIN;

UPDATE public.roles
SET administrator = FALSE
WHERE is_default = TRUE
  AND administrator = TRUE;

CREATE OR REPLACE FUNCTION public.skool_protect_default_role()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.is_default THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'The @everyone role cannot be deleted.';
    END IF;
    IF NOT NEW.is_default
      OR NEW.server_id <> OLD.server_id
      OR NEW.name <> OLD.name
    THEN
      RAISE EXCEPTION 'The @everyone role identity cannot be changed.';
    END IF;
    IF NEW.administrator THEN
      RAISE EXCEPTION 'Administrator must be granted through a custom role.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

COMMIT;
