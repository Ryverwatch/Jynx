-- Repair invite generation on Supabase projects where pgcrypto is outside the function search path.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_create_server_invite(
  p_server_id UUID,
  p_expires_in_hours INTEGER DEFAULT 168,
  p_max_uses INTEGER DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_code TEXT;
BEGIN
  IF NOT public.skool_has_server_permission_for('create_invites', p_server_id) THEN
    RAISE EXCEPTION 'You cannot create invites for this server.';
  END IF;

  IF p_expires_in_hours IS NOT NULL
    AND (p_expires_in_hours < 1 OR p_expires_in_hours > 8760)
  THEN
    RAISE EXCEPTION 'Invite expiration must be between 1 hour and 1 year.';
  END IF;

  LOOP
    new_code := substr(
      replace(pg_catalog.gen_random_uuid()::TEXT, '-', ''),
      1,
      12
    );
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.server_invites
      WHERE code = new_code
    );
  END LOOP;

  INSERT INTO public.server_invites (
    code,
    server_id,
    created_by,
    max_uses,
    expires_at
  )
  VALUES (
    new_code,
    p_server_id,
    auth.uid(),
    p_max_uses,
    CASE
      WHEN p_expires_in_hours IS NULL THEN NULL
      ELSE NOW() + make_interval(hours => p_expires_in_hours)
    END
  );

  RETURN new_code;
END;
$$;

REVOKE ALL
  ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER)
  FROM PUBLIC;

GRANT EXECUTE
  ON FUNCTION public.skool_create_server_invite(UUID, INTEGER, INTEGER)
  TO authenticated;

COMMIT;
