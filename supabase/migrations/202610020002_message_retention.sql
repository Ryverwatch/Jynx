-- Keep the newest 200 messages in each channel.
-- Each new message removes at most one oldest message after the limit is exceeded.
BEGIN;

CREATE INDEX IF NOT EXISTS messages_channel_created_id_idx
  ON public.messages(channel_id, created_at, id);

CREATE OR REPLACE FUNCTION public.skool_trim_channel_messages()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_oldest_id uuid;
BEGIN
  -- Serialize retention for this channel so simultaneous sends cannot trim the same row.
  PERFORM pg_advisory_xact_lock(hashtext(NEW.channel_id));

  IF (SELECT count(*) FROM public.messages WHERE channel_id = NEW.channel_id) > 200 THEN
    SELECT id INTO v_oldest_id
    FROM public.messages
    WHERE channel_id = NEW.channel_id
    ORDER BY created_at ASC, id ASC
    LIMIT 1;

    IF v_oldest_id IS NOT NULL THEN
      DELETE FROM public.messages WHERE id = v_oldest_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.skool_trim_channel_messages() FROM PUBLIC;

DROP TRIGGER IF EXISTS skool_trim_channel_messages ON public.messages;
CREATE TRIGGER skool_trim_channel_messages
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.skool_trim_channel_messages();

COMMIT;
