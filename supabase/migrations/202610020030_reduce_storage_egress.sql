-- Reduce Storage egress and remove media that no longer belongs to live content.
BEGIN;

-- These limits are enforced by Supabase Storage even if a client bypasses the
-- app's smaller upload checks. Updating bucket configuration is supported;
-- deleting rows from storage.objects directly is not.
UPDATE storage.buckets
SET file_size_limit = 12582912
WHERE id = 'avatars';

UPDATE storage.buckets
SET file_size_limit = 20971520
WHERE id = 'skoolreals';

UPDATE storage.buckets
SET file_size_limit = 3145728
WHERE id = 'server-assets';

-- Storage objects must be deleted through the Storage API. These functions now
-- update relational records only; the client removes files before calling them.
CREATE OR REPLACE FUNCTION public.skool_update_server_icon(p_server_id UUID, p_icon_url TEXT, p_storage_path TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.skool_has_server_permission_for('manage_server', p_server_id) THEN
    RAISE EXCEPTION 'You cannot manage this server.';
  END IF;
  UPDATE public.servers
  SET icon_url = p_icon_url, icon_storage_path = p_storage_path
  WHERE id = p_server_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.skool_delete_server(p_server_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND is_system) THEN
    RAISE EXCEPTION 'The main server cannot be deleted.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.servers WHERE id = p_server_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Only the server owner can delete this server.';
  END IF;
  DELETE FROM public.servers WHERE id = p_server_id;
END;
$$;

COMMIT;
