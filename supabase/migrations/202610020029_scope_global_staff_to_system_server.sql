-- Legacy SKOOLchat owner/admin flags only apply inside the original system server.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_has_server_permission_for(p_permission TEXT, p_server_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.skool_is_server_member(p_server_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.servers
        WHERE id = p_server_id AND owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1
        FROM public.servers s
        JOIN public.profiles p ON p.id = auth.uid()
        WHERE s.id = p_server_id
          AND s.is_system
          AND (COALESCE(p.is_owner, FALSE) OR COALESCE(p.is_admin, FALSE))
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = auth.uid()
          AND r.server_id = p_server_id
          AND (
            r.administrator
            OR CASE p_permission
              WHEN 'manage_channels' THEN r.manage_channels
              WHEN 'manage_messages' THEN r.manage_messages
              WHEN 'create_invites' THEN r.create_invites
              WHEN 'manage_roles' THEN r.manage_roles
              WHEN 'manage_server' THEN r.manage_server
              ELSE FALSE
            END
          )
      )
    );
$$;

-- Keep the legacy helper for older clients, but bind its answer to the system
-- server instead of combining roles from every server.
CREATE OR REPLACE FUNCTION public.skool_has_server_permission(p_permission TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT public.skool_has_server_permission_for(p_permission, s.id)
      FROM public.servers s
      WHERE s.is_system
      ORDER BY s.created_at
      LIMIT 1
    ),
    FALSE
  );
$$;

DROP POLICY IF EXISTS messages_role_manage_delete ON public.messages;
DROP POLICY IF EXISTS "messages_update" ON public.messages;
CREATE POLICY "messages_update" ON public.messages FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  );

DROP POLICY IF EXISTS "messages_delete" ON public.messages;
CREATE POLICY "messages_delete" ON public.messages FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_id
        AND public.skool_has_server_permission_for('manage_messages', c.server_id)
    )
  );

CREATE OR REPLACE FUNCTION public.skool_kick_server_member(p_server_id UUID, p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_roles', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage members.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = p_user_id) THEN
    RAISE EXCEPTION 'The server owner cannot be removed.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.servers s
    JOIN public.profiles p ON p.id = p_user_id
    WHERE s.id = p_server_id
      AND s.is_system
      AND p.is_owner
  ) THEN
    RAISE EXCEPTION 'The SKOOLchat owner cannot be removed from the main server.';
  END IF;
  DELETE FROM public.user_roles
  WHERE user_id = p_user_id
    AND role_id IN (SELECT id FROM public.roles WHERE server_id = p_server_id);
  DELETE FROM public.server_members WHERE server_id = p_server_id AND user_id = p_user_id;
END;
$$;

COMMIT;
