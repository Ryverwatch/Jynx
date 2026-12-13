-- Prevent read-receipt updates from repeatedly triggering themselves through
-- Realtime. Only unread messages need to be changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.skool_mark_dm_read(p_conversation_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.direct_messages AS message
  SET read_at = NOW()
  WHERE message.conversation_id = p_conversation_id
    AND message.sender_id <> auth.uid()
    AND message.read_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.direct_conversations AS conversation
      WHERE conversation.id = p_conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    );
$$;

REVOKE ALL ON FUNCTION public.skool_mark_dm_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skool_mark_dm_read(UUID) TO authenticated;

COMMIT;
